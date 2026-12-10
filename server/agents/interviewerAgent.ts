import type {
  DifficultyLevel,
  GeneratedQuestion,
  InterviewTrack,
  InterviewTurn,
  ResumeProfile,
  VoiceAccent,
  VoiceName,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

function pickVoiceForPersona(
  persona: string,
  track: InterviewTrack,
  voiceAccent: VoiceAccent = 'indian-female'
): { voiceName: VoiceName; voiceStyle: string } {
  const lower = persona.toLowerCase();
  const isHr = lower.includes('hr') || lower.includes('behavioral') || lower.includes('people');
  const isManager = lower.includes('hiring manager') || lower.includes('director') || lower.includes('lead');
  const isArchitect = lower.includes('system') || lower.includes('architect') || track === 'System Design';
  const prosody = 'Use warm conversational pacing, natural pauses between clauses, and authentic human inflection — never robotic or monotone.';

  if (voiceAccent === 'indian-female') {
    if (isHr) {
      return {
        voiceName: 'Zephyr',
        voiceStyle: `Natural Indian English female HR & Behavioral interviewer (warm Bengaluru/Mumbai tone). Speak with genuine empathy and encouraging warmth. ${prosody}`,
      };
    }
    if (isArchitect) {
      return {
        voiceName: 'Kore',
        voiceStyle: `Natural Indian English female Principal Architect (calm Bengaluru/Mumbai tone). Speak thoughtfully and articulately with measured clarity. ${prosody}`,
      };
    }
    if (isManager) {
      return {
        voiceName: 'Kore',
        voiceStyle: `Natural Indian English female Engineering Hiring Manager (modern Bengaluru/Mumbai tone). Speak approachably, crisply, and warmly. ${prosody}`,
      };
    }
    return {
      voiceName: 'Zephyr',
      voiceStyle: `Natural Indian English female Senior Engineer (curious, friendly Bengaluru/Mumbai tone). Speak naturally like a peer in a live conversation. ${prosody}`,
    };
  }

  if (voiceAccent === 'indian-male') {
    if (isHr) {
      return {
        voiceName: 'Puck',
        voiceStyle: `Natural Indian English male HR & People Partner (warm Bengaluru/Mumbai tone). Speak encouragingly, openly, and conversationally. ${prosody}`,
      };
    }
    if (isArchitect) {
      return {
        voiceName: 'Charon',
        voiceStyle: `Natural Indian English male Principal Architect (calm Bengaluru/Mumbai tone). Speak steadily and thoughtfully with crisp enunciation. ${prosody}`,
      };
    }
    if (isManager) {
      return {
        voiceName: 'Fenrir',
        voiceStyle: `Natural Indian English male Engineering Hiring Manager (composed Bengaluru/Mumbai tone). Speak warmly, clearly, and engagingly. ${prosody}`,
      };
    }
    return {
      voiceName: 'Fenrir',
      voiceStyle: `Natural Indian English male Senior Engineer (articulate Bengaluru/Mumbai tone). Speak naturally and collaboratively like a real human interviewer. ${prosody}`,
    };
  }

  if (isHr) {
    return {
      voiceName: 'Zephyr',
      voiceStyle: `Warm, empathetic HR & Behavioral interviewer speaking clearly and encouragingly. ${prosody}`,
    };
  }
  if (isManager) {
    return {
      voiceName: 'Kore',
      voiceStyle: `Approachable, sharp Engineering Hiring Manager speaking naturally in a live conversation. ${prosody}`,
    };
  }
  if (isArchitect) {
    return {
      voiceName: 'Charon',
      voiceStyle: `Calm, thoughtful Principal Software Architect speaking at a steady, engaging pace. ${prosody}`,
    };
  }
  return {
    voiceName: 'Fenrir',
    voiceStyle: `Articulate, curious Senior Engineer speaking naturally like a real human interviewer. ${prosody}`,
  };
}

const INTERVIEWER_SCHEMA = `{
  "agentPersona": "string (e.g. 'Ananya · Engineering Hiring Manager' or 'Arjun · Principal Technical Architect')",
  "topic": "string",
  "category": "Technical | HR | Project-Based | Scenario-Based",
  "difficulty": "Easy | Medium | Hard | Junior | Mid-Level | Senior | Staff",
  "spokenIntro": "string (1-2 natural spoken sentences reacting warmly and specifically to what the candidate just said, or greeting them on Turn 1)",
  "question": "string (ONE focused, crisp interview question to ask right now)",
  "adaptationReason": "string (1 concise sentence explaining how prior answers / Agent 2 / Agent 4 / Agent 5 / Agent 6 guided this turn)",
  "expectedSignals": ["string (3-4 strong-answer indicators)"]
}`;

export async function runInterviewerAgent(params: {
  userId: string;
  sessionId?: string;
  candidateName?: string;
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  resumeProfile?: ResumeProfile;
  questionBank?: GeneratedQuestion[];
  previousTurns: InterviewTurn[];
  elapsedMinutes?: number;
  durationMinutes?: number;
  voiceAccent?: VoiceAccent;
}): Promise<Omit<InterviewTurn, 'index'>> {
  const meta = getAgentMetadata('ai_interviewer');
  const turnNumber = params.previousTurns.length + 1;
  const isOpening = turnNumber === 1;
  const latestTurn = params.previousTurns[params.previousTurns.length - 1];
  const voiceAccent: VoiceAccent = params.voiceAccent || 'indian-female';
  const durationMinutes = params.durationMinutes ?? 20;
  const elapsedMinutes = params.elapsedMinutes ?? 0;
  const remainingMinutes = Math.max(0, durationMinutes - elapsedMinutes);

  const personaGuidance =
    voiceAccent === 'indian-female'
      ? "Use a natural Indian female interviewer persona (e.g., 'Ananya · Engineering Hiring Manager', 'Priya · Principal Technical Architect', or 'Kavya · Senior People Partner') and maintain consistent persona identity across turns."
      : voiceAccent === 'indian-male'
        ? "Use a natural Indian male interviewer persona (e.g., 'Arjun · Principal Technical Architect', 'Rohan · Engineering Hiring Manager', or 'Vikram · Senior Staff Engineer') and maintain consistent persona identity across turns."
        : "Use a natural senior interviewer persona (e.g., 'Maya · Engineering Hiring Manager' or 'Alex · Principal Technical Architect').";

  const questionPlanSummary = (params.questionBank || [])
    .slice(0, 6)
    .map(
      (q, i) =>
        `${i + 1}. [${q.category} · ${q.difficulty}] (${q.topic}): ${q.question}`
    )
    .join('\n');

  const conversationLog = params.previousTurns
    .slice(-6)
    .map((t) => {
      const ev = t.evaluation;
      const techLine = ev
        ? `Answer Evaluator: ${ev.scoreOutOf10 ?? Number((ev.overallScore / 10).toFixed(1))}/10 (${ev.overallScore}/100) | Directive: ${ev.nextDifficultyAdjustment} | Missing: ${(ev.missedKeyPoints || []).join('; ') || 'None'}`
        : 'Not yet evaluated';
      const commLine = ev?.agentReports?.communication
        ? `Communication Analyzer (${ev.agentReports.communication.score}/100): ${ev.agentReports.communication.verdict}`
        : '';
      const vidLine = ev?.agentReports?.video
        ? `Video Analyzer (${ev.agentReports.video.score}/100): ${ev.agentReports.video.verdict}`
        : '';
      return `Turn ${t.index + 1} [${t.agentPersona} · ${t.topic}]:
Question: ${t.question}
Candidate Reply: ${(t.answer || '').slice(0, 900)}
${techLine}
${commLine}
${vidLine}`.trim();
    })
    .join('\n\n');

  const timePacingNote =
    remainingMinutes <= 2
      ? `Only ~${remainingMinutes} min remaining out of ${durationMinutes} min — keep this question concise and focused as a strong wrap-up question.`
      : `${remainingMinutes} min remaining out of ${durationMinutes} min target duration — pace depth naturally for this interview length.`;

  const userPrompt = `Live Interview Context:
- Candidate: ${params.resumeProfile?.candidateName || params.candidateName || 'Candidate'}
- Target Role: ${params.targetRole}
- Track: ${params.track}
- Target Level: ${params.difficulty}
- Current Turn: #${turnNumber}
- Scheduled Duration: ${durationMinutes} minutes (Elapsed: ${elapsedMinutes} min | Remaining: ${remainingMinutes} min)
- Time Pacing Guidance: ${timePacingNote}
- Persona Guidance: ${personaGuidance}

Personalized Question Plan (from Agent 2 Question Generator):
${questionPlanSummary || 'Generate a role-aligned question directly.'}

Conversation History & Multi-Agent Evaluations:
${conversationLog || 'Opening turn — start the conversation warmly.'}

INSTRUCTIONS:
1. Ask strictly ONE focused question at a time.
2. Sound genuinely like a real human interviewer speaking aloud — warm, attentive, never scripted ("Thank you for your response. Here is question 2" is forbidden).
3. ${
    isOpening
      ? 'Greet the candidate naturally, briefly introduce yourself in character, mention the scheduled duration naturally if helpful, and transition into a strong opening question drawn from the Agent 2 Question Plan.'
      : `In "spokenIntro", react specifically to a concrete detail from Turn ${latestTurn.index + 1}'s answer, then seamlessly ask a follow-up or pivot question. If Answer Evaluator returned "probe_deeper", unpack the exact gap or missing concept. If "escalate", raise complexity/constraints. If a topic has been explored for 2 consecutive turns, pivot to an uncovered question from Agent 2's blueprint.`
  }
4. Explain briefly in "adaptationReason" how Agent 2 / Agent 4 / Agent 5 / Agent 6 outputs steered this turn.`;

  const result = await executeTrackedAgent<any>({
    agentId: 'ai_interviewer',
    userId: params.userId,
    sessionId: params.sessionId,
    inputSummary: {
      turnNumber,
      targetRole: params.targetRole,
      track: params.track,
      durationMinutes,
      voiceAccent,
      previousTurnCount: params.previousTurns.length,
      lastDirective: latestTurn?.evaluation?.nextDifficultyAdjustment || 'opening',
    },
    summarizeResult: (data) => ({
      preview: `Turn #${turnNumber} (${data?.topic || params.track}): "${String(
        data?.question || ''
      ).slice(0, 140)}"`,
      outputSummary: {
        turnNumber,
        agentPersona: data?.agentPersona,
        topic: data?.topic,
        category: data?.category,
        difficulty: data?.difficulty,
        adaptationReason: data?.adaptationReason,
      },
    }),
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: INTERVIEWER_SCHEMA,
      }),
  });

  const parsed = result.data || {};
  const defaultPersona =
    voiceAccent === 'indian-female'
      ? 'Ananya · Engineering Hiring Manager'
      : voiceAccent === 'indian-male'
        ? 'Arjun · Principal Technical Architect'
        : 'Alex · Principal Technical Architect';
  const persona = String(parsed.agentPersona || defaultPersona);
  const { voiceName, voiceStyle } = pickVoiceForPersona(persona, params.track, voiceAccent);

  const validCategories = ['Technical', 'HR', 'Project-Based', 'Scenario-Based'] as const;
  const category = validCategories.includes(parsed.category) ? parsed.category : 'Technical';

  return {
    agentPersona: persona,
    voiceName,
    voiceStyle,
    topic: String(parsed.topic || params.track),
    category,
    difficulty: String(parsed.difficulty || params.difficulty),
    spokenIntro: String(parsed.spokenIntro || '').trim() || undefined,
    question: String(parsed.question || '').trim(),
    adaptationReason: String(parsed.adaptationReason || '').trim() || undefined,
    expectedSignals: Array.isArray(parsed.expectedSignals)
      ? parsed.expectedSignals.map(String).filter(Boolean).slice(0, 5)
      : [],
  };
}
