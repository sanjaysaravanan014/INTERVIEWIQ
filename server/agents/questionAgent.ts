import crypto from 'crypto';
import type {
  DifficultyLevel,
  GeneratedQuestion,
  InterviewTrack,
  ResumeProfile,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const QUESTION_BANK_SCHEMA = `{
  "questions": [
    {
      "category": "Technical | HR | Project-Based | Scenario-Based",
      "difficulty": "Easy | Medium | Hard",
      "topic": "string",
      "question": "string (crisp, realistic interview question)",
      "rationale": "string (why this question matters for this candidate/role)",
      "expectedSignals": ["string (3-4 strong-answer indicators)"]
    }
  ]
}`;

const VALID_CATEGORIES: GeneratedQuestion['category'][] = [
  'Technical',
  'HR',
  'Project-Based',
  'Scenario-Based',
];
const VALID_DIFFICULTIES: GeneratedQuestion['difficulty'][] = ['Easy', 'Medium', 'Hard'];

export async function runQuestionGeneratorAgent(params: {
  userId: string;
  sessionId?: string;
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  resumeProfile?: ResumeProfile;
}): Promise<GeneratedQuestion[]> {
  const meta = getAgentMetadata('question_generator');

  const profileContext = params.resumeProfile
    ? `Candidate Profile (from Agent 1 Resume Analyzer):
- Candidate: ${params.resumeProfile.candidateName} (${params.resumeProfile.yearsExperience} yrs, ${params.resumeProfile.seniorityLevel})
- Technical Skills: ${(params.resumeProfile.technicalSkills || params.resumeProfile.skills).join(', ')}
- Soft Skills: ${(params.resumeProfile.softSkills || []).join(', ') || 'Not specified'}
- Projects: ${params.resumeProfile.projects.map((p) => `${p.name}: ${p.highlights}`).join(' | ') || 'None listed'}
- Missing Role Skills: ${(params.resumeProfile.missingSkills || params.resumeProfile.gaps).join(', ') || 'None noted'}
- Recommended Focus: ${params.resumeProfile.recommendedFocus.join('; ')}`
    : 'No resume attached — generate questions strictly aligned with the target role, track, and seniority level.';

  const userPrompt = `Design a tailored 6-question interview blueprint for:
- Target Role: ${params.targetRole}
- Interview Track: ${params.track}
- Target Seniority: ${params.difficulty}

${profileContext}

Include a thoughtful mix across Technical, HR, Project-Based, and Scenario-Based categories (weighted toward the "${params.track}" track), spanning Easy, Medium, and Hard difficulty levels so the AI Interviewer can adapt dynamically.`;

  const result = await executeTrackedAgent<{ questions?: any[] }>({
    agentId: 'question_generator',
    userId: params.userId,
    sessionId: params.sessionId,
    inputSummary: {
      targetRole: params.targetRole,
      track: params.track,
      difficulty: params.difficulty,
      hasResumeProfile: Boolean(params.resumeProfile),
    },
    summarizeResult: (data) => {
      const qs = Array.isArray(data?.questions) ? data.questions : [];
      return {
        preview: `Generated ${qs.length} personalized questions across Technical, HR, Project, and Scenario tracks.`,
        outputSummary: {
          questionCount: qs.length,
          categories: Array.from(new Set(qs.map((q: any) => q?.category).filter(Boolean))),
          difficulties: Array.from(new Set(qs.map((q: any) => q?.difficulty).filter(Boolean))),
        },
      };
    },
    run: () =>
      invokeStructuredAgent<{ questions?: any[] }>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: QUESTION_BANK_SCHEMA,
      }),
  });

  const rawList = Array.isArray(result.data?.questions) ? result.data.questions : [];
  const normalized: GeneratedQuestion[] = rawList
    .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 8)
    .slice(0, 8)
    .map((q) => ({
      id: crypto.randomUUID(),
      category: VALID_CATEGORIES.includes(q.category) ? q.category : 'Technical',
      difficulty: VALID_DIFFICULTIES.includes(q.difficulty) ? q.difficulty : 'Medium',
      topic: String(q.topic || params.track).slice(0, 80),
      question: String(q.question).trim(),
      rationale: String(q.rationale || 'Validates core competency for the target role.').trim(),
      expectedSignals: Array.isArray(q.expectedSignals)
        ? q.expectedSignals.map(String).filter(Boolean).slice(0, 5)
        : ['Clear structured reasoning', 'Concrete technical specifics'],
    }));

  if (normalized.length === 0) {
    throw new Error('Interview Question Generator returned an empty question list.');
  }

  return normalized;
}
