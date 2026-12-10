import type {
  FinalReport,
  InterviewSession,
  QuestionMarkSummary,
  ResumeProfile,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const FEEDBACK_SCHEMA = `{
  "overallScore": "number (0 to 100)",
  "technicalKnowledgeScore": "number (0 to 100)",
  "communicationScore": "number (0 to 100)",
  "answerRelevanceScore": "number (0 to 100)",
  "readinessVerdict": "Strong Hire | Hire | Lean Hire | Needs Preparation",
  "executiveSummary": "string (3-4 sentence evidence-backed hiring committee debrief)",
  "competencyScores": {
    "technical": "number (0 to 100)",
    "problemSolving": "number (0 to 100)",
    "communication": "number (0 to 100)",
    "presentation": "number (0 to 100)",
    "roleFit": "number (0 to 100)"
  },
  "topStrengths": ["string (3-4 concrete strengths observed across turns)"],
  "weaknesses": ["string (3-4 concrete weaknesses or recurring gaps)"],
  "priorityGaps": ["string (3-4 high-priority topics to address before interviews)"],
  "recommendedTopics": ["string (4-5 focused technical/behavioral practice topics)"],
  "learningResources": [
    {
      "topic": "string",
      "resourceType": "Documentation | System Design Lab | Practice Drill | Book / Guide",
      "recommendation": "string (specific actionable resource or exercise)"
    }
  ],
  "studyRoadmap": [
    {
      "day": "string (e.g. 'Days 1–2', 'Days 3–4', 'Days 5–6', 'Day 7')",
      "focus": "string",
      "action": "string"
    }
  ],
  "trendSummary": "string (concise comparison against prior completed interviews, or baseline note if first session)"
}`;

export async function runFeedbackGeneratorAgent(params: {
  userId: string;
  session: InterviewSession;
  resumeProfile?: ResumeProfile;
  previousCompletedSessions: InterviewSession[];
}): Promise<FinalReport> {
  const meta = getAgentMetadata('feedback_generator');
  const answeredTurns = params.session.turns.filter((t) => t.answer && t.evaluation);

  const questionWiseMarks: QuestionMarkSummary[] = answeredTurns.map((t) => {
    const ev = t.evaluation!;
    return {
      turnIndex: t.index,
      topic: t.topic,
      question: t.question,
      scoreOutOf10: ev.scoreOutOf10 ?? Number((ev.overallScore / 10).toFixed(1)),
      overallScore: ev.overallScore,
      relevanceScore: ev.relevanceScore ?? ev.overallScore,
      correctConcepts: ev.correctConcepts || ev.strengths || [],
      incorrectConcepts: ev.incorrectExplanations || ev.missedKeyPoints || [],
      idealAnswer:
        ev.idealAnswer ||
        'Structure the response around core trade-offs, failure modes, and measurable production outcomes.',
    };
  });

  const avgOf = (vals: number[], fallback = 65) =>
    vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : fallback;

  const avgTechnical = avgOf(answeredTurns.map((t) => t.evaluation!.technicalAccuracy));
  const avgComm = avgOf(answeredTurns.map((t) => t.evaluation!.communication));
  const avgRelevance = avgOf(
    answeredTurns.map((t) => t.evaluation!.relevanceScore ?? t.evaluation!.overallScore)
  );
  const avgOverall = avgOf(answeredTurns.map((t) => t.evaluation!.overallScore));

  const priorScores = params.previousCompletedSessions
    .filter((s) => s.id !== params.session.id && s.finalReport)
    .map((s) => s.finalReport!.overallScore);

  const previousAverageScore =
    priorScores.length > 0
      ? Math.round(priorScores.reduce((a, b) => a + b, 0) / priorScores.length)
      : null;

  const transcriptSummary = answeredTurns
    .map((t) => {
      const ev = t.evaluation!;
      return `Q${t.index + 1} [${t.topic} · ${t.difficulty}]: ${t.question}
Answer: ${(t.answer || '').slice(0, 700)}
Scores: ${ev.scoreOutOf10 ?? (ev.overallScore / 10).toFixed(1)}/10 (Tech ${ev.technicalAccuracy}, Relevance ${ev.relevanceScore ?? ev.overallScore}, Comm ${ev.communication})
Correct Concepts: ${(ev.correctConcepts || []).join('; ') || 'N/A'}
Incorrect/Missing: ${[...(ev.incorrectExplanations || []), ...(ev.missedKeyPoints || [])].join('; ') || 'None'}
Speech: ${t.speechMetrics ? `${t.speechMetrics.mode}, ${t.speechMetrics.wpm} WPM, ${t.speechMetrics.fillerCount} fillers, ${t.speechMetrics.longPauseCount || 0} long pauses` : 'text'}
Video: ${ev.videoAnalysis ? `${ev.videoAnalysis.faceVisibility}, ${ev.videoAnalysis.gazeDirection}, framing ${ev.videoAnalysis.postureScore}/100` : 'not enabled'}`;
    })
    .join('\n\n');

  const userPrompt = `Aggregate all multi-agent evaluations into a Final Performance Report:
- Target Role: ${params.session.targetRole}
- Track: ${params.session.track}
- Difficulty: ${params.session.difficulty}
- Questions Answered: ${answeredTurns.length}
- Computed Turn Averages: Overall ${avgOverall}/100, Technical ${avgTechnical}/100, Communication ${avgComm}/100, Relevance ${avgRelevance}/100
- Resume Missing Skills (Agent 1): ${(params.resumeProfile?.missingSkills || params.resumeProfile?.gaps || []).join(', ') || 'None attached'}
- Historical Baseline: ${
    previousAverageScore !== null
      ? `${priorScores.length} prior completed session(s) averaging ${previousAverageScore}/100`
      : 'First completed interview session (no prior baseline)'
  }

Per-Turn Multi-Agent Evidence:
${transcriptSummary}`;

  const result = await executeTrackedAgent<any>({
    agentId: 'feedback_generator',
    userId: params.userId,
    sessionId: params.session.id,
    inputSummary: {
      sessionId: params.session.id,
      turnsEvaluated: answeredTurns.length,
      priorSessionsCompared: priorScores.length,
    },
    summarizeResult: (data) => ({
      preview: `Final Verdict: ${data?.readinessVerdict || 'Completed'} · Overall ${
        Number(data?.overallScore) || avgOverall
      }/100 · ${Array.isArray(data?.studyRoadmap) ? data.studyRoadmap.length : 0}-step roadmap.`,
      outputSummary: {
        overallScore: data?.overallScore,
        technicalKnowledgeScore: data?.technicalKnowledgeScore,
        communicationScore: data?.communicationScore,
        answerRelevanceScore: data?.answerRelevanceScore,
        readinessVerdict: data?.readinessVerdict,
      },
    }),
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: FEEDBACK_SCHEMA,
      }),
  });

  const raw = result.data || {};
  const clamp = (v: unknown, fb: number) =>
    Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(v)) ? Number(v) : fb)));

  const overallScore = clamp(raw.overallScore, avgOverall);
  const technicalKnowledgeScore = clamp(raw.technicalKnowledgeScore, avgTechnical);
  const communicationScore = clamp(raw.communicationScore, avgComm);
  const answerRelevanceScore = clamp(raw.answerRelevanceScore, avgRelevance);

  const validVerdicts = ['Strong Hire', 'Hire', 'Lean Hire', 'Needs Preparation'] as const;
  const readinessVerdict = validVerdicts.includes(raw.readinessVerdict)
    ? raw.readinessVerdict
    : overallScore >= 85
      ? 'Strong Hire'
      : overallScore >= 72
        ? 'Hire'
        : overallScore >= 58
          ? 'Lean Hire'
          : 'Needs Preparation';

  const scoreDelta =
    previousAverageScore !== null ? overallScore - previousAverageScore : null;

  return {
    overallScore,
    technicalKnowledgeScore,
    communicationScore,
    answerRelevanceScore,
    readinessVerdict,
    executiveSummary: String(
      raw.executiveSummary ||
        'Multi-agent hiring synthesis completed across technical depth, relevance, and communication.'
    ),
    competencyScores: {
      technical: clamp(raw.competencyScores?.technical, technicalKnowledgeScore),
      problemSolving: clamp(raw.competencyScores?.problemSolving, avgTechnical),
      communication: clamp(raw.competencyScores?.communication, communicationScore),
      presentation: clamp(raw.competencyScores?.presentation, communicationScore),
      roleFit: clamp(raw.competencyScores?.roleFit, answerRelevanceScore),
    },
    questionWiseMarks,
    topStrengths: Array.isArray(raw.topStrengths) ? raw.topStrengths.map(String).slice(0, 5) : [],
    weaknesses: Array.isArray(raw.weaknesses)
      ? raw.weaknesses.map(String).slice(0, 5)
      : Array.isArray(raw.priorityGaps)
        ? raw.priorityGaps.map(String).slice(0, 5)
        : [],
    priorityGaps: Array.isArray(raw.priorityGaps) ? raw.priorityGaps.map(String).slice(0, 5) : [],
    recommendedTopics: Array.isArray(raw.recommendedTopics)
      ? raw.recommendedTopics.map(String).slice(0, 6)
      : [],
    learningResources: Array.isArray(raw.learningResources)
      ? raw.learningResources.slice(0, 5).map((lr: any) => ({
          topic: String(lr?.topic || 'Core Engineering'),
          resourceType: String(lr?.resourceType || 'Practice Drill'),
          recommendation: String(lr?.recommendation || ''),
        }))
      : [],
    studyRoadmap: Array.isArray(raw.studyRoadmap)
      ? raw.studyRoadmap.slice(0, 5).map((item: any) => ({
          day: String(item?.day || 'Next Step'),
          focus: String(item?.focus || 'Core Skill'),
          action: String(item?.action || ''),
        }))
      : [],
    historicalComparison: {
      previousSessionCount: priorScores.length,
      previousAverageScore,
      scoreDelta,
      trendSummary: String(
        raw.trendSummary ||
          (previousAverageScore !== null
            ? `Scored ${overallScore}/100 vs your previous average of ${previousAverageScore}/100 (${
                scoreDelta! >= 0 ? `+${scoreDelta}` : scoreDelta
              } pts).`
            : 'Baseline session recorded. Complete another session to unlock longitudinal progress deltas.')
      ),
    },
    generatedAt: new Date().toISOString(),
    providerUsed: result.provider,
    modelUsed: result.model,
  };
}
