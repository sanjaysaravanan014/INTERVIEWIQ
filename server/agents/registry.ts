import crypto from 'crypto';
import type {
  AgentCardSummary,
  AgentDetailViewData,
  AgentExecutionRecord,
  AgentId,
  AgentMetadata,
  AgentStatus,
} from '../../src/types.ts';
import { store } from '../store.ts';
import { eventBus } from '../services/eventBus.ts';
import type { AgentCompletionResult } from '../services/grokClient.ts';

export const AGENT_REGISTRY: AgentMetadata[] = [
  {
    id: 'resume_analyzer',
    order: 1,
    name: 'Resume Analyzer',
    shortRole: 'Candidate Profile & Gap Extractor',
    responsibility:
      'Parses uploaded PDF and text resumes to extract candidate details, education, experience, technical and soft skills, projects, certifications, and missing role skills.',
    responsibilities: [
      'Accept PDF, image, and plain-text resume uploads',
      'Extract candidate identity, education, and work history',
      'Classify technical skills vs soft skills and certifications',
      'Identify projects and detect missing target-role skills',
      'Produce a validated JSON candidate profile for downstream agents',
    ],
    systemInstructions:
      'You are Agent 1 (Resume Analyzer) in a multi-agent smart interview platform. Parse the candidate resume strictly from provided evidence without fabricating experience. Identify candidate name, education, work experience, technical skills, soft skills, projects, certifications, strengths, and missing skills relative to the target role. Return strictly valid JSON.',
    inputSpec: '{ targetRole, fileName, extractedText | documentAttachment }',
    outputSpec:
      '{ candidateName, summary, yearsExperience, seniorityLevel, education[], experience[], technicalSkills[], softSkills[], projects[], certifications[], missingSkills[], strengths[], gaps[], recommendedFocus[] }',
    executionMode: 'async_queue',
  },
  {
    id: 'question_generator',
    order: 2,
    name: 'Interview Question Generator',
    shortRole: 'Personalized Question Strategist',
    responsibility:
      'Receives the structured candidate profile from Resume Analyzer and generates categorized Technical, HR, Project-Based, and Scenario-Based questions scaled by difficulty.',
    responsibilities: [
      'Consume structured candidate profile JSON from Agent 1',
      'Generate personalized Technical, HR, Project-Based, and Scenario-Based questions',
      'Categorize questions into Easy, Medium, and Hard difficulty tiers',
      'Tailor every question to the candidate target role and resume gaps',
    ],
    systemInstructions:
      'You are Agent 2 (Interview Question Generator). Using the candidate profile from Agent 1 and the selected job role, design a balanced, realistic set of Technical, HR, Project-Based, and Scenario-Based interview questions categorized by Easy, Medium, and Hard difficulty, each with clear expected signals and rationale. Return strictly valid JSON.',
    inputSpec: '{ targetRole, track, difficulty, resumeProfile? }',
    outputSpec:
      '{ questions: [{ id, category, difficulty, topic, question, rationale, expectedSignals[] }] }',
    executionMode: 'sequential',
  },
  {
    id: 'ai_interviewer',
    order: 3,
    name: 'AI Interviewer',
    shortRole: 'Live Conversational Lead',
    responsibility:
      'Conducts a natural human-like interview one question at a time, maintains conversation context, asks dynamic follow-ups, adapts difficulty, and paces interview duration.',
    responsibilities: [
      'Ask one focused conversational question at a time',
      'React naturally to previous candidate answers before pivoting',
      'Maintain full conversation context and follow-up continuity',
      'Dynamically escalate or probe deeper based on Answer Evaluator scores',
      'Manage pacing and persona handoffs across interview topics',
    ],
    systemInstructions:
      'You are Agent 3 (AI Interviewer). Conduct a realistic, warm, professional human interview one question at a time. Never sound robotic. React specifically to what the candidate just said in spokenIntro, then ask a targeted follow-up or next question guided by Agent 2 question strategy and Agent 4/5/6 evaluations. Adapt difficulty naturally and return strictly valid JSON.',
    inputSpec:
      '{ candidateName, targetRole, track, difficulty, questionBank[], previousTurns[], latestEvaluations }',
    outputSpec:
      '{ agentPersona, topic, category, difficulty, spokenIntro, question, adaptationReason, expectedSignals[] }',
    executionMode: 'sequential',
  },
  {
    id: 'answer_evaluator',
    order: 4,
    name: 'Answer Evaluator',
    shortRole: 'Independent Technical Grader',
    responsibility:
      'Independently grades every candidate answer for technical correctness, relevance, and completeness, identifies missing or incorrect concepts, scores out of 10, and writes an ideal answer.',
    responsibilities: [
      'Grade technical correctness, relevance, and completeness independently',
      'Identify correct concepts, incorrect explanations, and missing key concepts',
      'Generate calibrated scores out of 10 (and 0–100 rubric breakdown)',
      'Provide a concise model Ideal Answer and actionable improvement guidance',
    ],
    systemInstructions:
      'You are Agent 4 (Answer Evaluator). Evaluate the candidate answer objectively and independently from the interviewer. Assess technical correctness, relevance to the exact question asked, and completeness. Explicitly list correct concepts, incorrect explanations, and missing concepts. Score out of 10 (0.0–10.0) and 0–100, write a concise ideal answer, and explain concretely how to improve. Return strictly valid JSON.',
    inputSpec: '{ targetRole, track, difficulty, question, expectedSignals[], candidateAnswer }',
    outputSpec:
      '{ scoreOutOf10, overallScore, technicalAccuracy, relevanceScore, completenessScore, problemSolving, correctConcepts[], incorrectExplanations[], missingConcepts[], idealAnswer, improvementExplanation, nextDifficultyAdjustment }',
    executionMode: 'parallel_conditional',
  },
  {
    id: 'communication_analyzer',
    order: 5,
    name: 'Communication Analyzer',
    shortRole: 'Speech Pacing & Clarity Specialist',
    responsibility:
      'Analyzes speech transcripts, speaking speed (WPM), filler words, pause durations, and spoken structure when voice mode is enabled—without fabricating acoustic tone claims.',
    responsibilities: [
      'Analyze voice transcripts and deterministic speech timing metrics',
      'Detect filler words, speaking speed (WPM), and long pauses',
      'Evaluate structural clarity and conciseness of spoken delivery',
      'Respect measurement boundaries (never fabricate vocal tone from text)',
    ],
    systemInstructions:
      'You are Agent 5 (Communication Analyzer). Combine deterministic speech telemetry (WPM, duration, filler words, long pauses, sentence structure) with the candidate transcript to evaluate clarity, pacing, and spoken structure. Be strictly honest about measurement limits: never claim to measure vocal pitch, accent, or pronunciation acoustics from transcript text alone. Return strictly valid JSON.',
    inputSpec: '{ question, transcript, deterministicSpeechMetrics }',
    outputSpec:
      '{ communicationScore, verdict, observations[], improvements[], pacingFeedback, nextProbeSuggestion }',
    executionMode: 'parallel_conditional',
  },
  {
    id: 'video_analyzer',
    order: 6,
    name: 'Video Analyzer',
    shortRole: 'Visual Presentation Coach',
    responsibility:
      'Processes optional, permission-granted webcam frames to evaluate face visibility, camera gaze alignment, head stability, and framing—strictly avoiding personality or honesty inferences.',
    responsibilities: [
      'Run strictly after explicit user webcam permission',
      'Assess face visibility, gaze direction toward camera, and framing',
      'Evaluate head movement stability and lighting clarity',
      'Never infer intelligence, honesty, personality, or emotion from facial appearance',
    ],
    systemInstructions:
      'You are Agent 6 (Video Analyzer). Inspect the provided webcam snapshot(s) and framing metadata strictly for objective video presentation quality: face visibility, camera-lens gaze alignment, head stability, posture framing, and lighting. STRICT ETHICAL BOUNDARY: Never infer intelligence, honesty, truthfulness, personality, or emotional state from facial appearance. Return strictly valid JSON.',
    inputSpec: '{ framesBase64[], videoTelemetry }',
    outputSpec:
      '{ postureScore, eyeContactScore, composureScore, faceVisibility, gazeDirection, headMovement, framingQuality, summary, tips[] }',
    executionMode: 'parallel_conditional',
  },
  {
    id: 'feedback_generator',
    order: 7,
    name: 'Feedback Generator',
    shortRole: 'Executive Debrief & Roadmap Synthesizer',
    responsibility:
      'Aggregates results from Agents 1–6 plus prior interview history to calculate final scores, question-wise marks, strengths/weaknesses, learning resources, and a tailored improvement roadmap.',
    responsibilities: [
      'Synthesize outputs from Resume, Question, Evaluator, Communication, and Video agents',
      'Compute overall, technical knowledge, communication, and answer relevance scores',
      'Compile question-wise marks, correct/incorrect concepts, and ideal answers',
      'Generate recommended topics, learning resources, and a study roadmap',
      'Compare current performance against previous interview sessions',
    ],
    systemInstructions:
      'You are Agent 7 (Feedback Generator). Aggregate all multi-agent turn evaluations, communication/video reports, resume context, and previous session history into a comprehensive, evidence-backed Final Performance Report with hiring readiness verdict, strengths, weaknesses, recommended topics, learning resources, personalized study roadmap, and historical trend comparison. Return strictly valid JSON.',
    inputSpec: '{ session, resumeProfile?, previousSessionsSummary }',
    outputSpec:
      '{ overallScore, technicalKnowledgeScore, communicationScore, answerRelevanceScore, readinessVerdict, executiveSummary, competencyScores, topStrengths[], weaknesses[], recommendedTopics[], learningResources[], studyRoadmap[], historicalComparison }',
    executionMode: 'async_queue',
  },
];

export function getAgentMetadata(agentId: AgentId): AgentMetadata {
  const found = AGENT_REGISTRY.find((a) => a.id === agentId);
  if (!found) {
    throw new Error(`Unknown agent ID: ${agentId}`);
  }
  return found;
}

// Live in-memory status per userId:agentId for real-time Processing indicators
const liveStatusMap = new Map<string, AgentStatus>();

function statusKey(userId: string, agentId: AgentId): string {
  return `${userId}:${agentId}`;
}

export function setLiveAgentStatus(
  userId: string,
  agentId: AgentId,
  status: AgentStatus,
  detail?: string
): void {
  liveStatusMap.set(statusKey(userId, agentId), status);
  eventBus.publish({
    type: 'agent:status',
    userId,
    agentId,
    status,
    detail,
    timestamp: new Date().toISOString(),
  });
}

export async function executeTrackedAgent<T>(params: {
  agentId: AgentId;
  userId: string;
  sessionId?: string;
  inputSummary: Record<string, unknown>;
  summarizeResult: (data: T) => { preview: string; outputSummary: Record<string, unknown> };
  run: () => Promise<AgentCompletionResult<T>>;
}): Promise<AgentCompletionResult<T>> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  setLiveAgentStatus(params.userId, params.agentId, 'processing', 'Executing agent task');

  try {
    const result = await params.run();
    const durationMs = Date.now() - t0;
    const { preview, outputSummary } = params.summarizeResult(result.data);

    const record: AgentExecutionRecord = {
      id: crypto.randomUUID(),
      agentId: params.agentId,
      userId: params.userId,
      sessionId: params.sessionId,
      status: 'completed',
      provider: result.provider,
      model: result.model,
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      totalTokens: result.totalTokens,
      estimatedCostUsd: result.estimatedCostUsd,
      inputSummary: params.inputSummary,
      outputSummary,
      resultPreview: preview.slice(0, 260),
    };

    store.recordAgentExecution(record);
    setLiveAgentStatus(params.userId, params.agentId, 'completed', record.resultPreview);
    return result;
  } catch (err) {
    const durationMs = Date.now() - t0;
    const errorMessage = err instanceof Error ? err.message : String(err);

    const record: AgentExecutionRecord = {
      id: crypto.randomUUID(),
      agentId: params.agentId,
      userId: params.userId,
      sessionId: params.sessionId,
      status: 'failed',
      provider: 'gemini-free',
      model: process.env.FREE_AI_MODEL || 'gemini-4-hydrogen',
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      inputSummary: params.inputSummary,
      resultPreview: `Failed: ${errorMessage.slice(0, 200)}`,
      errorMessage: errorMessage.slice(0, 500),
    };

    store.recordAgentExecution(record);
    setLiveAgentStatus(params.userId, params.agentId, 'failed', record.errorMessage);
    throw err;
  }
}

export function getAgentCardsForUser(userId: string): AgentCardSummary[] {
  const allExecutions = store.listAgentExecutionsByUser(userId);

  return AGENT_REGISTRY.map((meta) => {
    const runs = allExecutions.filter((e) => e.agentId === meta.id);
    const completed = runs.filter((e) => e.status === 'completed');
    const failed = runs.filter((e) => e.status === 'failed');
    const latest = runs[0] || null;
    const latestCompleted = completed[0] || null;
    const latestFailed = failed[0] || null;

    const liveStatus = liveStatusMap.get(statusKey(userId, meta.id));
    const derivedStatus: AgentStatus =
      liveStatus === 'processing'
        ? 'processing'
        : latest
          ? latest.status
          : 'idle';

    const totalTokens = runs.reduce((acc, r) => acc + r.totalTokens, 0);
    const estimatedCostUsd = Number(
      runs.reduce((acc, r) => acc + r.estimatedCostUsd, 0).toFixed(6)
    );
    const avgLatencyMs =
      completed.length > 0
        ? Math.round(completed.reduce((acc, r) => acc + r.durationMs, 0) / completed.length)
        : 0;

    return {
      ...meta,
      status: derivedStatus,
      lastExecutionTime: latest?.completedAt || null,
      completedTasks: completed.length,
      failedTasks: failed.length,
      latestResult: latestCompleted?.resultPreview || null,
      latestError: latest?.status === 'failed' ? latestFailed?.errorMessage || null : null,
      totalTokens,
      estimatedCostUsd,
      avgLatencyMs,
    };
  });
}

export function getAgentDetailForUser(userId: string, agentId: AgentId): AgentDetailViewData {
  const cards = getAgentCardsForUser(userId);
  const agent = cards.find((c) => c.id === agentId);
  if (!agent) {
    throw new Error(`Unknown agent: ${agentId}`);
  }
  const history = store.listAgentExecutionsByUser(userId, agentId).slice(0, 40);
  const errorLogs = history.filter((h) => h.status === 'failed');
  const completed = history.filter((h) => h.status === 'completed');

  const promptTokens = history.reduce((acc, r) => acc + r.promptTokens, 0);
  const completionTokens = history.reduce((acc, r) => acc + r.completionTokens, 0);
  const totalTokens = history.reduce((acc, r) => acc + r.totalTokens, 0);
  const estimatedCostUsd = Number(
    history.reduce((acc, r) => acc + r.estimatedCostUsd, 0).toFixed(6)
  );
  const avgLatencyMs =
    completed.length > 0
      ? Math.round(completed.reduce((acc, r) => acc + r.durationMs, 0) / completed.length)
      : 0;

  return {
    agent,
    history,
    errorLogs,
    usage: {
      totalCalls: history.length,
      completedCalls: completed.length,
      failedCalls: errorLogs.length,
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd,
      avgLatencyMs,
    },
  };
}
