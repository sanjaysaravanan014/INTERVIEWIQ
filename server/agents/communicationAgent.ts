import type {
  InterviewTrack,
  InterviewTurn,
  SpecialistAgentReport,
  SpeechMetrics,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { analyzeSpeechDeterministic } from '../services/speechService.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const COMMUNICATION_SCHEMA = `{
  "communicationScore": "number (0 to 100)",
  "verdict": "string (1 crisp sentence evaluating spoken structure, pacing, and clarity)",
  "pacingFeedback": "string (specific advice based strictly on measured WPM, fillers, and pauses)",
  "observations": ["string (2-3 concrete delivery observations)"],
  "improvements": ["string (2-3 actionable speaking improvements)"],
  "nextProbeSuggestion": "string (communication focus suggestion for next turn)"
}`;

export interface CommunicationAnalyzerResult {
  communicationScore: number;
  pacingFeedback: string;
  improvements: string[];
  report: SpecialistAgentReport;
}

export async function runCommunicationAnalyzerAgent(params: {
  userId: string;
  sessionId?: string;
  targetRole: string;
  track: InterviewTrack;
  turn: InterviewTurn;
  transcript: string;
  speechMetrics: SpeechMetrics;
}): Promise<CommunicationAnalyzerResult> {
  const meta = getAgentMetadata('communication_analyzer');
  const deterministic = analyzeSpeechDeterministic(params.transcript, params.speechMetrics);

  const userPrompt = `Voice Communication Analysis Task:
- Target Role: ${params.targetRole}
- Track: ${params.track}
- Question Asked: ${params.turn.question}

Deterministic Speech Telemetry (measured directly from capture):
- Capture Mode: ${deterministic.mode}
- Duration: ${deterministic.durationSeconds} seconds
- Word Count: ${deterministic.wordCount} words (${deterministic.sentenceCount} sentences, avg ${deterministic.avgWordsPerSentence} words/sentence)
- Speaking Speed: ${deterministic.wpm} WPM (${deterministic.pacingBand}; ideal range 125–155 WPM)
- Filler Words: ${deterministic.fillerCount} total (${deterministic.fillerRatePer100Words} per 100 words) — detected: ${deterministic.detectedFillers.join(', ') || 'none'}
- Long Pauses (>= 2.5s): ${deterministic.longPauseCount} (longest pause: ${deterministic.longestPauseSeconds}s)
- Lexical Diversity: ${deterministic.lexicalDiversity}
- Measurement Scope: ${deterministic.measurementScopeNotice}

Spoken Transcript:
${params.transcript.slice(0, 5000)}

Provide honest, grounded communication coaching based on the measured pacing, pauses, filler frequency, and transcript structure. Do NOT claim to hear vocal pitch, accent, or pronunciation acoustics.`;

  const result = await executeTrackedAgent<any>({
    agentId: 'communication_analyzer',
    userId: params.userId,
    sessionId: params.sessionId,
    inputSummary: {
      turnIndex: params.turn.index,
      mode: deterministic.mode,
      wpm: deterministic.wpm,
      fillerCount: deterministic.fillerCount,
      longPauseCount: deterministic.longPauseCount,
      durationSeconds: deterministic.durationSeconds,
    },
    summarizeResult: (data) => ({
      preview: `Score ${Number(data?.communicationScore) || 0}/100 · ${deterministic.wpm} WPM · ${
        deterministic.fillerCount
      } fillers · ${deterministic.longPauseCount} long pauses.`,
      outputSummary: {
        communicationScore: data?.communicationScore,
        wpm: deterministic.wpm,
        pacingBand: deterministic.pacingBand,
        fillerCount: deterministic.fillerCount,
        longPauseCount: deterministic.longPauseCount,
      },
    }),
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: COMMUNICATION_SCHEMA,
        preferFast: true,
      }),
  });

  const raw = result.data || {};
  const score = Math.max(
    0,
    Math.min(100, Math.round(Number.isFinite(Number(raw.communicationScore)) ? Number(raw.communicationScore) : 72))
  );

  return {
    communicationScore: score,
    pacingFeedback: String(
      raw.pacingFeedback || deterministic.measurementScopeNotice
    ),
    improvements: Array.isArray(raw.improvements) ? raw.improvements.map(String).slice(0, 4) : [],
    report: {
      agentId: 'communication_analyzer',
      agentName: meta.name,
      focusArea: 'Speech Pacing, Fillers & Pauses',
      score,
      verdict: String(raw.verdict || `${deterministic.wpm} WPM (${deterministic.pacingBand}) with ${deterministic.fillerCount} fillers.`),
      observations: Array.isArray(raw.observations) ? raw.observations.map(String).slice(0, 3) : [],
      nextProbeSuggestion: String(
        raw.nextProbeSuggestion || 'Encourage structured headline-first answers.'
      ),
      providerUsed: result.provider,
    },
  };
}
