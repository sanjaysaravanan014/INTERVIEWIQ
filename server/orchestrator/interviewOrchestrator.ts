import crypto from 'crypto';
import type {
  AnswerEvaluation,
  BackgroundJob,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  ResumeProfile,
  SpeechMetrics,
  VideoPresentationTelemetry,
  VoiceAccent,
} from '../../src/types.ts';
import { store } from '../store.ts';
import { eventBus } from '../services/eventBus.ts';
import { enqueueBackgroundJob } from '../services/jobQueue.ts';
import { parseUploadedResume } from '../services/resumeParser.ts';
import { runResumeAnalyzerAgent } from '../agents/resumeAgent.ts';
import { runQuestionGeneratorAgent } from '../agents/questionAgent.ts';
import { runInterviewerAgent } from '../agents/interviewerAgent.ts';
import { runAnswerEvaluatorAgent } from '../agents/evaluationAgent.ts';
import { runCommunicationAnalyzerAgent } from '../agents/communicationAgent.ts';
import { runVideoAnalyzerAgent } from '../agents/videoAgent.ts';
import { runFeedbackGeneratorAgent } from '../agents/feedbackAgent.ts';

/**
 * Central Multi-Agent Orchestrator
 * Coordinates all 7 specialized agents with strict input scoping, selective parallel execution,
 * sequential dependency handoffs, and background job support for heavy workflows.
 */
export const interviewOrchestrator = {
  /**
   * STEP 1 & STEP 2 (Synchronous): Parse uploaded resume + run Agent 1 (Resume Analyzer)
   */
  async analyzeResumeSync(params: {
    userId: string;
    targetRole: string;
    file?: Express.Multer.File;
    pastedText?: string;
  }): Promise<ResumeProfile> {
    const parsedInput = await parseUploadedResume({
      file: params.file,
      pastedText: params.pastedText,
    });

    const { profileData } = await runResumeAnalyzerAgent({
      userId: params.userId,
      targetRole: params.targetRole,
      parsedInput,
    });

    const profile: ResumeProfile = {
      id: crypto.randomUUID(),
      userId: params.userId,
      fileName: parsedInput.fileName,
      targetRole: params.targetRole,
      ...profileData,
      analyzedAt: new Date().toISOString(),
    };

    store.saveResume(profile);
    return profile;
  },

  /**
   * STEP 1 & STEP 2 (Asynchronous Background Queue): Parse PDF + run Agent 1 off the HTTP tick
   */
  enqueueResumeAnalysis(params: {
    userId: string;
    targetRole: string;
    file?: Express.Multer.File;
    pastedText?: string;
  }): BackgroundJob {
    // Capture buffer copy safely before returning HTTP 202
    const fileSnapshot = params.file
      ? {
          ...params.file,
          buffer: Buffer.from(params.file.buffer),
        }
      : undefined;

    return enqueueBackgroundJob({
      userId: params.userId,
      type: 'resume_analysis',
      initialStage: 'Queued for PDF extraction & Resume Analyzer (Agent 1)',
      worker: async ({ updateProgress }) => {
        updateProgress(25, 'Extracting text and document structure...');
        const parsedInput = await parseUploadedResume({
          file: fileSnapshot,
          pastedText: params.pastedText,
        });

        updateProgress(55, 'Agent 1 (Resume Analyzer) extracting skills, projects & missing skills...');
        const { profileData } = await runResumeAnalyzerAgent({
          userId: params.userId,
          targetRole: params.targetRole,
          parsedInput,
        });

        updateProgress(90, 'Validating candidate profile JSON & saving to database...');
        const profile: ResumeProfile = {
          id: crypto.randomUUID(),
          userId: params.userId,
          fileName: parsedInput.fileName,
          targetRole: params.targetRole,
          ...profileData,
          analyzedAt: new Date().toISOString(),
        };

        store.saveResume(profile);
        return { resume: profile };
      },
    });
  },

  /**
   * STEP 3 & STEP 4: Agent 2 (Question Generator) -> Agent 3 (AI Interviewer) opening turn
   */
  async startInterviewSession(params: {
    userId: string;
    candidateName?: string;
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeProfile?: ResumeProfile;
    durationMinutes?: number;
    voiceAccent?: VoiceAccent;
  }): Promise<InterviewSession> {
    const sessionId = crypto.randomUUID();
    const durationMinutes =
      typeof params.durationMinutes === 'number' && Number.isFinite(params.durationMinutes)
        ? Math.max(5, Math.min(120, Math.round(params.durationMinutes)))
        : 20;
    const voiceAccent: VoiceAccent = params.voiceAccent || 'indian-female';

    // Sequential Step 3: Agent 2 generates personalized Technical/HR/Project/Scenario questions
    const generatedQuestionBank = await runQuestionGeneratorAgent({
      userId: params.userId,
      sessionId,
      targetRole: params.targetRole,
      track: params.track,
      difficulty: params.difficulty,
      resumeProfile: params.resumeProfile,
    });

    // Sequential Step 4: Agent 3 opens the conversational interview using Agent 2's blueprint
    const firstTurn = await runInterviewerAgent({
      userId: params.userId,
      sessionId,
      candidateName: params.candidateName,
      targetRole: params.targetRole,
      track: params.track,
      difficulty: params.difficulty,
      resumeProfile: params.resumeProfile,
      questionBank: generatedQuestionBank,
      previousTurns: [],
      elapsedMinutes: 0,
      durationMinutes,
      voiceAccent,
    });

    const now = new Date().toISOString();
    const session: InterviewSession = {
      id: sessionId,
      userId: params.userId,
      title: `${params.targetRole} · ${params.track}`,
      targetRole: params.targetRole,
      track: params.track,
      difficulty: params.difficulty,
      resumeId: params.resumeProfile?.id,
      isOpenEnded: true,
      durationMinutes,
      voiceAccent,
      status: 'in_progress',
      generatedQuestionBank,
      turns: [{ index: 0, ...firstTurn }],
      createdAt: now,
      updatedAt: now,
    };

    store.saveInterview(session);
    return session;
  },

  /**
   * STEP 5, 6, 7 & NEXT TURN:
   * - Runs Agent 4 (Answer Evaluator) ALWAYS
   * - Runs Agent 5 (Communication Analyzer) in PARALLEL ONLY when voice mode is enabled
   * - Runs Agent 6 (Video Analyzer) in PARALLEL ONLY when permission-granted webcam frames exist
   * - Passes validated structured outputs sequentially to Agent 3 (AI Interviewer) for next adaptive turn
   */
  async processCandidateAnswer(params: {
    userId: string;
    session: InterviewSession;
    answer: string;
    speechMetrics?: SpeechMetrics;
    videoFrames?: string[];
    videoTelemetry?: VideoPresentationTelemetry;
    resumeProfile?: ResumeProfile;
    candidateName?: string;
  }): Promise<{
    interview: InterviewSession;
    latestEvaluation: AnswerEvaluation;
    readyToComplete: boolean;
  }> {
    const currentTurnIndex = params.session.turns.length - 1;
    const currentTurn = params.session.turns[currentTurnIndex];
    if (!currentTurn) {
      throw new Error('No active question found for this session.');
    }

    const shouldRunCommunication = params.speechMetrics?.mode === 'voice';
    const shouldRunVideo = Array.isArray(params.videoFrames) && params.videoFrames.length > 0;

    // Parallel execution of ONLY the applicable independent analysis agents
    const [evalResult, commResult, videoResult] = await Promise.all([
      runAnswerEvaluatorAgent({
        userId: params.userId,
        sessionId: params.session.id,
        targetRole: params.session.targetRole,
        track: params.session.track,
        difficulty: params.session.difficulty,
        turn: currentTurn,
        answer: params.answer,
      }),
      shouldRunCommunication && params.speechMetrics
        ? runCommunicationAnalyzerAgent({
            userId: params.userId,
            sessionId: params.session.id,
            targetRole: params.session.targetRole,
            track: params.session.track,
            turn: currentTurn,
            transcript: params.answer,
            speechMetrics: params.speechMetrics,
          }).catch(() => null)
        : Promise.resolve(null),
      shouldRunVideo && params.videoFrames
        ? runVideoAnalyzerAgent({
            userId: params.userId,
            sessionId: params.session.id,
            turnIndex: currentTurn.index,
            rawFrames: params.videoFrames,
            rawTelemetry: params.videoTelemetry,
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const communicationScore = commResult
      ? commResult.communicationScore
      : evalResult.depthAndClarity;

    const combinedOverall = commResult
      ? Math.round(evalResult.overallScore * 0.8 + commResult.communicationScore * 0.2)
      : evalResult.overallScore;

    const evaluation: AnswerEvaluation = {
      overallScore: combinedOverall,
      scoreOutOf10: evalResult.scoreOutOf10,
      technicalAccuracy: evalResult.technicalAccuracy,
      relevanceScore: evalResult.relevanceScore,
      completenessScore: evalResult.completenessScore,
      depthAndClarity: evalResult.depthAndClarity,
      problemSolving: evalResult.problemSolving,
      communication: communicationScore,
      correctConcepts: evalResult.correctConcepts,
      incorrectExplanations: evalResult.incorrectExplanations,
      idealAnswer: evalResult.idealAnswer,
      improvementExplanation: evalResult.improvementExplanation,
      strengths: evalResult.strengths,
      improvements: Array.from(
        new Set([...evalResult.improvements, ...(commResult?.improvements || [])])
      ).slice(0, 5),
      missedKeyPoints: evalResult.missingConcepts,
      conciseFeedback: [evalResult.report.verdict, commResult?.pacingFeedback]
        .filter(Boolean)
        .join(' '),
      nextDifficultyAdjustment: evalResult.nextDifficultyAdjustment,
      videoAnalysis: videoResult?.videoAnalysis,
      communicationNotes: commResult
        ? commResult.pacingFeedback
        : 'Typed response mode — Communication Analyzer runs automatically when Voice Mode is enabled.',
      agentReports: {
        technical: evalResult.report,
        communication: commResult?.report,
        video: videoResult?.report,
      },
    };

    currentTurn.answer = params.answer;
    currentTurn.speechMetrics = params.speechMetrics;
    currentTurn.evaluation = evaluation;
    currentTurn.answeredAt = new Date().toISOString();

    const elapsedMinutes = Math.max(
      0,
      Math.round((Date.now() - new Date(params.session.createdAt).getTime()) / 60000)
    );

    // Sequential handoff: Agent 3 generates next contextual follow-up or pivot question
    const nextTurn = await runInterviewerAgent({
      userId: params.userId,
      sessionId: params.session.id,
      candidateName: params.candidateName,
      targetRole: params.session.targetRole,
      track: params.session.track,
      difficulty: params.session.difficulty,
      resumeProfile: params.resumeProfile,
      questionBank: params.session.generatedQuestionBank,
      previousTurns: params.session.turns,
      elapsedMinutes,
      durationMinutes: params.session.durationMinutes ?? 20,
      voiceAccent: params.session.voiceAccent || 'indian-female',
    });

    params.session.turns.push({
      index: params.session.turns.length,
      ...nextTurn,
    });
    params.session.updatedAt = new Date().toISOString();
    store.saveInterview(params.session);

    eventBus.publish({
      type: 'interview:turn_evaluated',
      userId: params.userId,
      sessionId: params.session.id,
      turnIndex: currentTurn.index,
      overallScore: evaluation.overallScore,
      nextQuestionIndex: params.session.turns.length - 1,
    });

    return {
      interview: params.session,
      latestEvaluation: evaluation,
      readyToComplete: true,
    };
  },

  /**
   * STEP 8 (Synchronous): Agent 7 (Feedback Generator)
   */
  async completeInterviewSync(params: {
    userId: string;
    session: InterviewSession;
    resumeProfile?: ResumeProfile;
  }): Promise<InterviewSession> {
    const previousCompletedSessions = store
      .listInterviewsByUser(params.userId)
      .filter((s) => s.status === 'completed' && s.id !== params.session.id);

    const finalReport = await runFeedbackGeneratorAgent({
      userId: params.userId,
      session: params.session,
      resumeProfile: params.resumeProfile,
      previousCompletedSessions,
    });

    params.session.status = 'completed';
    params.session.finalReport = finalReport;
    params.session.updatedAt = new Date().toISOString();
    store.saveInterview(params.session);
    return params.session;
  },

  /**
   * STEP 8 (Asynchronous Background Queue): Heavy Final Performance Report generation
   */
  enqueueFinalReport(params: {
    userId: string;
    sessionId: string;
  }): BackgroundJob {
    return enqueueBackgroundJob({
      userId: params.userId,
      type: 'final_report',
      initialStage: 'Queued for Agent 7 (Feedback Generator) multi-agent synthesis',
      worker: async ({ updateProgress }) => {
        const session = store.findInterviewById(params.sessionId);
        if (!session || session.userId !== params.userId) {
          throw new Error('Interview session not found.');
        }

        updateProgress(30, 'Aggregating Agent 1–6 outputs and prior session benchmarks...');
        const resumeProfile = session.resumeId ? store.findResumeById(session.resumeId) : undefined;
        const previousCompletedSessions = store
          .listInterviewsByUser(params.userId)
          .filter((s) => s.status === 'completed' && s.id !== session.id);

        updateProgress(60, 'Agent 7 generating hiring debrief, ideal answers & roadmap...');
        const finalReport = await runFeedbackGeneratorAgent({
          userId: params.userId,
          session,
          resumeProfile,
          previousCompletedSessions,
        });

        updateProgress(92, 'Saving final performance report...');
        session.status = 'completed';
        session.finalReport = finalReport;
        session.updatedAt = new Date().toISOString();
        store.saveInterview(session);

        return { interview: session };
      },
    });
  },
};
