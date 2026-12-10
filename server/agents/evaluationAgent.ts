import type {
  DifficultyLevel,
  InterviewTrack,
  InterviewTurn,
  SpecialistAgentReport,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const EVALUATION_SCHEMA = `{
  "scoreOutOf10": "number (0.0 to 10.0, one decimal place)",
  "overallScore": "number (0 to 100)",
  "technicalAccuracy": "number (0 to 100)",
  "relevanceScore": "number (0 to 100)",
  "completenessScore": "number (0 to 100)",
  "depthAndClarity": "number (0 to 100)",
  "problemSolving": "number (0 to 100)",
  "verdict": "string (1 crisp sentence summarizing technical correctness and relevance)",
  "correctConcepts": ["string (concepts the candidate explained accurately)"],
  "incorrectExplanations": ["string (any inaccurate or flawed claims; empty array if none)"],
  "missingConcepts": ["string (important concepts omitted from the answer)"],
  "idealAnswer": "string (concise, high-signal model answer a strong candidate would give)",
  "improvementExplanation": "string (actionable explanation of how to elevate this answer)",
  "strengths": ["string (2-3 concrete strengths)"],
  "improvements": ["string (2-3 concrete technical improvements)"],
  "observations": ["string (2-3 concise auditor observations)"],
  "nextProbeSuggestion": "string (specific technical follow-up angle for AI Interviewer)",
  "nextDifficultyAdjustment": "escalate | maintain | probe_deeper"
}`;

export interface AnswerEvaluatorResult {
  scoreOutOf10: number;
  overallScore: number;
  technicalAccuracy: number;
  relevanceScore: number;
  completenessScore: number;
  depthAndClarity: number;
  problemSolving: number;
  correctConcepts: string[];
  incorrectExplanations: string[];
  missingConcepts: string[];
  idealAnswer: string;
  improvementExplanation: string;
  strengths: string[];
  improvements: string[];
  nextDifficultyAdjustment: 'escalate' | 'maintain' | 'probe_deeper';
  report: SpecialistAgentReport;
}

export async function runAnswerEvaluatorAgent(params: {
  userId: string;
  sessionId?: string;
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  turn: InterviewTurn;
  answer: string;
}): Promise<AnswerEvaluatorResult> {
  const meta = getAgentMetadata('answer_evaluator');

  const userPrompt = `Independent Answer Evaluation Task:
- Target Role: ${params.targetRole}
- Track: ${params.track}
- Target Difficulty: ${params.difficulty}
- Topic: ${params.turn.topic}
- Question Asked: ${params.turn.question}
- Expected Strong Signals: ${(params.turn.expectedSignals || []).join('; ') || 'Role-appropriate technical depth and relevance'}

Candidate Answer:
${params.answer.slice(0, 6000)}

Grade strictly and honestly. If the candidate dodged the question or gave a vague answer, reflect that in relevanceScore and scoreOutOf10.`;

  const result = await executeTrackedAgent<any>({
    agentId: 'answer_evaluator',
    userId: params.userId,
    sessionId: params.sessionId,
    inputSummary: {
      turnIndex: params.turn.index,
      topic: params.turn.topic,
      answerChars: params.answer.length,
    },
    summarizeResult: (data) => {
      const score10 = Number(data?.scoreOutOf10 ?? Number(((Number(data?.overallScore) || 0) / 10).toFixed(1)));
      return {
        preview: `Scored ${score10}/10 on "${params.turn.topic}" — ${String(
          data?.verdict || 'Evaluated technical accuracy and completeness.'
        ).slice(0, 140)}`,
        outputSummary: {
          scoreOutOf10: score10,
          technicalAccuracy: data?.technicalAccuracy,
          relevanceScore: data?.relevanceScore,
          completenessScore: data?.completenessScore,
          nextDifficultyAdjustment: data?.nextDifficultyAdjustment,
          missingConceptsCount: Array.isArray(data?.missingConcepts) ? data.missingConcepts.length : 0,
        },
      };
    },
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: EVALUATION_SCHEMA,
      }),
  });

  const raw = result.data || {};
  const clamp100 = (n: unknown, fallback = 60) =>
    Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(n)) ? Number(n) : fallback)));

  const technicalAccuracy = clamp100(raw.technicalAccuracy, 65);
  const relevanceScore = clamp100(raw.relevanceScore, technicalAccuracy);
  const completenessScore = clamp100(raw.completenessScore, technicalAccuracy);
  const depthAndClarity = clamp100(raw.depthAndClarity, completenessScore);
  const problemSolving = clamp100(raw.problemSolving, technicalAccuracy);

  const computedOverall = Math.round(
    technicalAccuracy * 0.35 +
      relevanceScore * 0.25 +
      completenessScore * 0.2 +
      problemSolving * 0.2
  );
  const overallScore = clamp100(raw.overallScore ?? computedOverall, computedOverall);
  const raw10 = Number(raw.scoreOutOf10);
  const scoreOutOf10 = Number(
    Math.max(0, Math.min(10, Number.isFinite(raw10) ? raw10 : overallScore / 10)).toFixed(1)
  );

  const adj: 'escalate' | 'maintain' | 'probe_deeper' =
    raw.nextDifficultyAdjustment === 'escalate' ||
    raw.nextDifficultyAdjustment === 'maintain' ||
    raw.nextDifficultyAdjustment === 'probe_deeper'
      ? raw.nextDifficultyAdjustment
      : overallScore >= 82
        ? 'escalate'
        : overallScore < 65
          ? 'probe_deeper'
          : 'maintain';

  const missingConcepts = Array.isArray(raw.missingConcepts)
    ? raw.missingConcepts.map(String).filter(Boolean).slice(0, 6)
    : [];
  const correctConcepts = Array.isArray(raw.correctConcepts)
    ? raw.correctConcepts.map(String).filter(Boolean).slice(0, 6)
    : [];
  const incorrectExplanations = Array.isArray(raw.incorrectExplanations)
    ? raw.incorrectExplanations.map(String).filter(Boolean).slice(0, 5)
    : [];

  return {
    scoreOutOf10,
    overallScore,
    technicalAccuracy,
    relevanceScore,
    completenessScore,
    depthAndClarity,
    problemSolving,
    correctConcepts,
    incorrectExplanations,
    missingConcepts,
    idealAnswer: String(
      raw.idealAnswer || 'Address the core architectural trade-offs directly with concrete metrics.'
    ),
    improvementExplanation: String(
      raw.improvementExplanation || 'Connect your explanation directly to the failure modes and constraints of the question.'
    ),
    strengths: Array.isArray(raw.strengths) ? raw.strengths.map(String).slice(0, 4) : [],
    improvements: Array.isArray(raw.improvements) ? raw.improvements.map(String).slice(0, 4) : [],
    nextDifficultyAdjustment: adj,
    report: {
      agentId: 'answer_evaluator',
      agentName: meta.name,
      focusArea: 'Correctness, Relevance & Completeness',
      score: overallScore,
      verdict: String(raw.verdict || `Scored ${scoreOutOf10}/10 for technical accuracy and relevance.`),
      observations: Array.isArray(raw.observations) ? raw.observations.map(String).slice(0, 3) : [],
      nextProbeSuggestion: String(
        raw.nextProbeSuggestion || 'Probe deeper into edge cases and trade-offs.'
      ),
      providerUsed: result.provider,
    },
  };
}
