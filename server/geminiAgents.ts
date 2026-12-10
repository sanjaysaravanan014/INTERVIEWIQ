import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AnswerEvaluation,
  DifficultyLevel,
  FinalReport,
  InterviewSession,
  InterviewTrack,
  InterviewTurn,
  ResumeProfile,
  SpecialistAgentReport,
  SpeechMetrics,
  VideoAnalysis,
  VoiceName,
} from '../src/types.ts';

const PRIMARY_MODEL = process.env.FREE_AI_MODEL || 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = process.env.FREE_FAST_MODEL || 'gemini-3.5-flash-lite';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const ALLOWED_VOICES: VoiceName[] = ['Kore', 'Charon', 'Puck', 'Fenrir', 'Zephyr'];

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientCapacityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('MODEL_TIMEOUT')
  );
}

async function generateWithResilience(
  ai: GoogleGenAI,
  request: {
    contents: any;
    config: Record<string, any>;
  },
  options?: { preferFastModel?: boolean }
) {
  const attempts: Array<{ model: string; delayMs: number; useThinking: boolean; timeoutMs: number }> =
    options?.preferFastModel
      ? [
          { model: FALLBACK_MODEL, delayMs: 0, useThinking: false, timeoutMs: 14000 },
          { model: PRIMARY_MODEL, delayMs: 350, useThinking: true, timeoutMs: 14000 },
          { model: FALLBACK_MODEL, delayMs: 1100, useThinking: false, timeoutMs: 18000 },
          { model: FALLBACK_MODEL, delayMs: 2400, useThinking: false, timeoutMs: 20000 },
        ]
      : [
          { model: PRIMARY_MODEL, delayMs: 0, useThinking: true, timeoutMs: 14000 },
          { model: FALLBACK_MODEL, delayMs: 300, useThinking: false, timeoutMs: 15000 },
          { model: FALLBACK_MODEL, delayMs: 1100, useThinking: false, timeoutMs: 18000 },
          { model: FALLBACK_MODEL, delayMs: 2400, useThinking: false, timeoutMs: 20000 },
        ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const step = attempts[i];
    if (step.delayMs > 0) {
      const jitter = Math.floor(Math.random() * 180);
      await new Promise((resolve) => setTimeout(resolve, step.delayMs + jitter));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config = { ...request.config };
      if (!step.useThinking) {
        delete config.thinkingConfig;
      }
      const result = await Promise.race([
        ai.models.generateContent({
          model: step.model,
          contents: request.contents,
          config,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('MODEL_TIMEOUT')), step.timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);
      return result;
    } catch (err: unknown) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (!isTransientCapacityError(err) || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
}

function parseJsonResponse<T>(rawText: string | undefined, fallbackMsg: string): T {
  if (!rawText || !rawText.trim()) {
    throw new Error(fallbackMsg);
  }
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function pickVoiceForPersona(persona: string, track: InterviewTrack): { voiceName: VoiceName; voiceStyle: string } {
  const lower = persona.toLowerCase();
  if (lower.includes('hr') || lower.includes('behavioral') || lower.includes('culture') || lower.includes('people')) {
    return {
      voiceName: 'Zephyr',
      voiceStyle: 'Warm, empathetic, natural conversational HR interviewer speaking clearly and encouragingly',
    };
  }
  if (lower.includes('hiring manager') || lower.includes('director') || lower.includes('lead')) {
    return {
      voiceName: 'Kore',
      voiceStyle: 'Approachable, sharp engineering manager speaking naturally in a live human conversation',
    };
  }
  if (lower.includes('system') || lower.includes('architect') || track === 'System Design') {
    return {
      voiceName: 'Charon',
      voiceStyle: 'Calm, thoughtful principal software architect speaking conversationally at a steady pace',
    };
  }
  return {
    voiceName: 'Fenrir',
    voiceStyle: 'Articulate, curious senior engineer speaking naturally like a real human interviewer',
  };
}

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ============================================================================
// HUMAN VOICE SYNTHESIS AGENT (Gemini 3.8 Flash Lite TTS)
// ============================================================================
function ensureWavAudio(
  audioBase64: string,
  rawMimeType?: string
): { audioBase64: string; mimeType: string } {
  const mime = (rawMimeType || '').trim();
  const lower = mime.toLowerCase();
  const buf = Buffer.from(audioBase64, 'base64');

  const hasRiffHeader =
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE';

  if (hasRiffHeader) {
    return {
      audioBase64,
      mimeType: lower.includes('l16') || lower.includes('pcm') || !mime ? 'audio/wav' : mime,
    };
  }

  // Wrap raw PCM (e.g. audio/L16;rate=24000 or audio/pcm) in a 44-byte RIFF WAV header
  if (!mime || lower.includes('l16') || lower.includes('pcm')) {
    const rateMatch = mime.match(/rate=(\d+)/i);
    const chMatch = mime.match(/channels=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    const channels = chMatch ? Number(chMatch[1]) || 1 : 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * channels * (bitsPerSample / 8);
    const blockAlign = channels * (bitsPerSample / 8);

    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + buf.length, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16); // PCM subchunk size
    header.writeUInt16LE(1, 20); // PCM format
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(buf.length, 40);

    return {
      audioBase64: Buffer.concat([header, buf]).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  return { audioBase64, mimeType: mime };
}

export async function synthesizeSpeechAgent(params: {
  text: string;
  voiceName?: string;
  style?: string;
  voiceAccent?: 'indian-female' | 'indian-male' | 'global';
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ai = getTtsAiClient();
  const accent = params.voiceAccent || 'indian-female';

  let voiceName: VoiceName = ALLOWED_VOICES.includes(params.voiceName as VoiceName)
    ? (params.voiceName as VoiceName)
    : accent === 'indian-male'
      ? 'Charon'
      : 'Kore';

  const customStyle = params.style?.trim();
  const baseProsody =
    'Speak warmly, naturally, and conversationally with relaxed human pauses and clear diction — never rushed, flat, or robotic.';

  let style = customStyle
    ? `${customStyle} ${baseProsody}`
    : `Warm, natural human interviewer speaking at a relaxed conversational pace. ${baseProsody}`;

  if (accent === 'indian-female') {
    if (
      !ALLOWED_VOICES.includes(params.voiceName as VoiceName) ||
      voiceName === 'Charon' ||
      voiceName === 'Fenrir' ||
      voiceName === 'Puck'
    ) {
      voiceName = 'Kore';
    }
    if (!customStyle) {
      style = `Natural, authentic Indian English female voice (modern Bengaluru/Mumbai senior tech interviewer tone) with subtle Indian English rhythm. ${baseProsody}`;
    }
  } else if (accent === 'indian-male') {
    if (
      !ALLOWED_VOICES.includes(params.voiceName as VoiceName) ||
      voiceName === 'Kore' ||
      voiceName === 'Zephyr'
    ) {
      voiceName = 'Charon';
    }
    if (!customStyle) {
      style = `Natural, authentic Indian English male voice (modern Bengaluru/Mumbai principal engineer tone) with subtle Indian English cadence. ${baseProsody}`;
    }
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: params.text.slice(0, 1800),
                  speechMetadata: {
                    style,
                  },
                } as any,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('MODEL_TIMEOUT')), 20000);
        }),
      ]);
      if (timer) clearTimeout(timer);

      const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inline?.data) {
        throw new Error('Speech synthesis returned empty audio.');
      }
      return ensureWavAudio(inline.data, inline.mimeType);
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
      if (!isTransientCapacityError(err) || attempt === 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

// ============================================================================
// SPEECH-TO-TEXT AGENT (Gemini 3.5 Flash Lite Audio Transcription)
// ============================================================================
export async function transcribeSpeechAgent(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<{ transcript: string }> {
  const ai = getAiClient();
  const base64Data = params.audioBase64.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!base64Data) {
    throw new Error('Audio payload is empty.');
  }
  const cleanMimeType = (params.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';

  const response = await generateWithResilience(
    ai,
    {
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: cleanMimeType,
                data: base64Data,
              },
            },
            {
              text:
                'Transcribe the candidate’s spoken interview answer accurately. ' +
                'Return ONLY the plain transcript text with natural punctuation and capitalization. ' +
                'Do not add speaker labels, timestamps, commentary, or markdown. ' +
                'If the audio contains only silence or no intelligible speech, return an empty string.',
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
      },
    },
    { preferFastModel: true }
  );

  const transcript = (response.text ?? '').trim();
  return { transcript };
}

// ============================================================================
// AGENT 1: RESUME INTELLIGENCE AGENT
// ============================================================================
export async function analyzeResumeAgent(params: {
  fileBase64?: string;
  fileMimeType?: string;
  resumeText?: string;
  targetRole: string;
  fileName: string;
}): Promise<Omit<ResumeProfile, 'id' | 'userId' | 'fileName' | 'targetRole' | 'analyzedAt'>> {
  const ai = getAiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.fileBase64 && params.fileMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.fileMimeType,
        data: params.fileBase64,
      },
    });
  }

  const promptText = `You are the Resume Intelligence Agent for InterviewIQ, a senior technical and HR hiring specialist.
Analyze the candidate's resume for the target role: "${params.targetRole}".
Extract accurate, concrete signals directly from the resume without fabricating experience.
${params.resumeText ? `\nResume Content:\n${params.resumeText.slice(0, 24000)}` : '\nAnalyze the attached resume document carefully, extracting all visible candidate details, experience, skills, and projects.'}

Return a structured JSON object matching the schema.`;

  parts.push({ text: promptText });

  const response = await generateWithResilience(ai, {
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          candidateName: { type: Type.STRING },
          summary: { type: Type.STRING },
          yearsExperience: { type: Type.NUMBER },
          seniorityLevel: { type: Type.STRING },
          skills: { type: Type.ARRAY, items: { type: Type.STRING } },
          projects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                highlights: { type: Type.STRING },
              },
              required: ['name', 'highlights'],
            },
          },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendedFocus: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'candidateName',
          'summary',
          'yearsExperience',
          'seniorityLevel',
          'skills',
          'projects',
          'strengths',
          'gaps',
          'recommendedFocus',
        ],
      },
    },
  });

  const parsed = parseJsonResponse<{
    candidateName: string;
    summary: string;
    yearsExperience: number;
    seniorityLevel: string;
    skills: string[];
    projects: { name: string; highlights: string }[];
    strengths: string[];
    gaps: string[];
    recommendedFocus: string[];
  }>(response.text, 'Resume Intelligence Agent returned an empty response.');

  const validLevels: DifficultyLevel[] = ['Junior', 'Mid-Level', 'Senior', 'Staff'];
  const normalizedLevel = validLevels.includes(parsed.seniorityLevel as DifficultyLevel)
    ? (parsed.seniorityLevel as DifficultyLevel)
    : 'Mid-Level';

  return {
    candidateName: parsed.candidateName || 'Candidate',
    summary: parsed.summary || 'Resume analyzed successfully.',
    yearsExperience: Number.isFinite(parsed.yearsExperience)
      ? Math.max(0, Math.round(parsed.yearsExperience))
      : 0,
    seniorityLevel: normalizedLevel,
    skills: (parsed.skills || []).slice(0, 16),
    projects: (parsed.projects || []).slice(0, 4),
    strengths: (parsed.strengths || []).slice(0, 5),
    gaps: (parsed.gaps || []).slice(0, 5),
    recommendedFocus: (parsed.recommendedFocus || []).slice(0, 5),
  };
}

// ============================================================================
// MULTI-AGENT EVALUATION COUNCIL (PARALLEL SPECIALIST AGENTS)
// Agent 2A: Technical & Domain Depth Analyst
// Agent 2B: Communication, Speech & Video Presentation Coach
// ============================================================================
async function runTechnicalSpecialistAgent(
  ai: GoogleGenAI,
  params: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    turn: InterviewTurn;
    answer: string;
  }
): Promise<{
  technicalAccuracy: number;
  depthAndClarity: number;
  problemSolving: number;
  strengths: string[];
  missedKeyPoints: string[];
  report: SpecialistAgentReport;
  nextDifficultyAdjustment: 'escalate' | 'maintain' | 'probe_deeper';
}> {
  const prompt = `You are the Technical & Domain Specialist Agent on an InterviewIQ multi-agent evaluation council.
Evaluate ONLY the technical substance, architectural reasoning, domain accuracy, and problem-solving depth of the candidate's answer for a ${params.difficulty} ${params.targetRole} (${params.track} round).

Question Asked (${params.turn.topic}):
${params.turn.question}

Expected Signals:
${params.turn.expectedSignals.map((s) => `- ${s}`).join('\n')}

Candidate's Answer:
${params.answer.slice(0, 12000)}

Instructions:
- Be rigorous and honest (0-100 scores). Weak, vague, or off-topic answers must score below 45; solid practical answers 70-82; deep answers covering trade-offs, edge cases, and concrete metrics 86-96.
- Provide a crisp 1-2 sentence verdict, 2-3 specific technical observations, missed key points, and a concrete "nextProbeSuggestion" telling the Interviewer Agent what specific technical claim, gap, or edge case to follow up on next!
- Set nextDifficultyAdjustment to "escalate" (>=82), "probe_deeper" (<65), or "maintain".`;

  const response = await generateWithResilience(ai, {
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          technicalAccuracy: { type: Type.NUMBER },
          depthAndClarity: { type: Type.NUMBER },
          problemSolving: { type: Type.NUMBER },
          verdict: { type: Type.STRING },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          missedKeyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
          observations: { type: Type.ARRAY, items: { type: Type.STRING } },
          nextProbeSuggestion: { type: Type.STRING },
          nextDifficultyAdjustment: { type: Type.STRING },
        },
        required: [
          'technicalAccuracy',
          'depthAndClarity',
          'problemSolving',
          'verdict',
          'strengths',
          'missedKeyPoints',
          'observations',
          'nextProbeSuggestion',
          'nextDifficultyAdjustment',
        ],
      },
    },
  });

  const parsed = parseJsonResponse<any>(
    response.text,
    'Technical Specialist Agent returned an empty analysis.'
  );
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const tech = clamp(parsed.technicalAccuracy);
  const depth = clamp(parsed.depthAndClarity);
  const ps = clamp(parsed.problemSolving);
  const avg = Math.round((tech + depth + ps) / 3);
  const adj =
    parsed.nextDifficultyAdjustment === 'escalate' ||
    parsed.nextDifficultyAdjustment === 'probe_deeper' ||
    parsed.nextDifficultyAdjustment === 'maintain'
      ? parsed.nextDifficultyAdjustment
      : avg >= 82
        ? 'escalate'
        : avg < 65
          ? 'probe_deeper'
          : 'maintain';

  return {
    technicalAccuracy: tech,
    depthAndClarity: depth,
    problemSolving: ps,
    strengths: (parsed.strengths || []).slice(0, 4),
    missedKeyPoints: (parsed.missedKeyPoints || []).slice(0, 4),
    nextDifficultyAdjustment: adj,
    report: {
      agentName: 'Technical Depth Agent',
      focusArea: params.turn.topic || params.track,
      score: avg,
      verdict: parsed.verdict || 'Technical substance evaluated.',
      observations: (parsed.observations || []).slice(0, 3),
      nextProbeSuggestion:
        parsed.nextProbeSuggestion || 'Probe concrete edge cases and production trade-offs.',
    },
  };
}

async function runCommunicationCoachAgent(
  ai: GoogleGenAI,
  params: {
    targetRole: string;
    track: InterviewTrack;
    turn: InterviewTurn;
    answer: string;
    speechMetrics?: SpeechMetrics;
    videoFramesBase64?: string[];
  }
): Promise<{
  communication: number;
  improvements: string[];
  conciseFeedback: string;
  videoAnalysis?: VideoAnalysis;
  report: SpecialistAgentReport;
}> {
  const hasVideo = Array.isArray(params.videoFramesBase64) && params.videoFramesBase64.length > 0;
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (hasVideo && params.videoFramesBase64) {
    for (const frame of params.videoFramesBase64.slice(0, 2)) {
      const stripped = frame.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
      if (stripped.length > 100) {
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: stripped,
          },
        });
      }
    }
  }

  const speechContext = params.speechMetrics
    ? `Delivery Telemetry:
- Mode: ${params.speechMetrics.mode}
- Speaking pace: ${params.speechMetrics.wpm} WPM
- Duration: ${params.speechMetrics.durationSeconds}s (${params.speechMetrics.wordCount} words)
- Filler words: ${params.speechMetrics.fillerCount} (${params.speechMetrics.fillerWords.join(', ') || 'none'})`
    : 'Written response submitted.';

  const prompt = `You are the Communication, Behavioral & Presentation Coach Agent on an InterviewIQ multi-agent council.
Evaluate how clearly, persuasively, and structurally the candidate communicated their answer for a ${params.targetRole} (${params.track}) interview.

Question Asked:
${params.turn.question}

Candidate's Answer:
${params.answer.slice(0, 10000)}

${speechContext}

Instructions:
- Score communication clarity & executive presence (0-100).
- Identify 2-3 specific observations about storytelling structure (STAR / top-down framing), conciseness, confidence, pacing, or filler usage.
- Suggest one coaching angle ("nextProbeSuggestion") for the interviewer (e.g., asking for a concrete real-world ownership example, stakeholder pushback, or clearer structure).
${
  hasVideo
    ? '- Attached webcam frame(s) were captured during the answer. Populate videoAnalysis (postureScore, eyeContactScore, composureScore 0-100, summary, tips).'
    : '- No video frames attached; omit videoAnalysis.'
}`;

  parts.push({ text: prompt });

  const properties: Record<string, any> = {
    communication: { type: Type.NUMBER },
    verdict: { type: Type.STRING },
    conciseFeedback: { type: Type.STRING },
    observations: { type: Type.ARRAY, items: { type: Type.STRING } },
    improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
    nextProbeSuggestion: { type: Type.STRING },
  };
  const required = [
    'communication',
    'verdict',
    'conciseFeedback',
    'observations',
    'improvements',
    'nextProbeSuggestion',
  ];

  if (hasVideo) {
    properties.videoAnalysis = {
      type: Type.OBJECT,
      properties: {
        postureScore: { type: Type.NUMBER },
        eyeContactScore: { type: Type.NUMBER },
        composureScore: { type: Type.NUMBER },
        summary: { type: Type.STRING },
        tips: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['postureScore', 'eyeContactScore', 'composureScore', 'summary', 'tips'],
    };
    required.push('videoAnalysis');
  }

  const response = await generateWithResilience(
    ai,
    {
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties,
          required,
        },
      },
    },
    { preferFastModel: true }
  );

  const parsed = parseJsonResponse<any>(
    response.text,
    'Communication Coach Agent returned an empty analysis.'
  );
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const comm = clamp(parsed.communication);

  let videoAnalysis: VideoAnalysis | undefined;
  if (hasVideo && parsed.videoAnalysis) {
    videoAnalysis = {
      postureScore: clamp(parsed.videoAnalysis.postureScore),
      eyeContactScore: clamp(parsed.videoAnalysis.eyeContactScore),
      composureScore: clamp(parsed.videoAnalysis.composureScore),
      summary: parsed.videoAnalysis.summary || 'Video presentation analyzed.',
      tips: (parsed.videoAnalysis.tips || []).slice(0, 3),
    };
  }

  return {
    communication: comm,
    improvements: (parsed.improvements || []).slice(0, 4),
    conciseFeedback: parsed.conciseFeedback || parsed.verdict || 'Communication evaluated.',
    videoAnalysis,
    report: {
      agentName: hasVideo ? 'Communication & Video Coach' : 'Communication & Clarity Coach',
      focusArea: hasVideo ? 'Structure, Speech & Presence' : 'Structure, Clarity & Pacing',
      score: comm,
      verdict: parsed.verdict || 'Delivery analyzed.',
      observations: (parsed.observations || []).slice(0, 3),
      nextProbeSuggestion:
        parsed.nextProbeSuggestion || 'Ask for a concrete measurable outcome from past experience.',
    },
  };
}

export async function evaluateAnswerMultiAgent(params: {
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  turn: InterviewTurn;
  answer: string;
  speechMetrics?: SpeechMetrics;
  videoFramesBase64?: string[];
}): Promise<AnswerEvaluation> {
  const ai = getAiClient();

  // Execute Technical Specialist Agent and Communication/Video Coach Agent in parallel
  const [techResult, commResult] = await Promise.all([
    runTechnicalSpecialistAgent(ai, {
      targetRole: params.targetRole,
      track: params.track,
      difficulty: params.difficulty,
      turn: params.turn,
      answer: params.answer,
    }),
    runCommunicationCoachAgent(ai, {
      targetRole: params.targetRole,
      track: params.track,
      turn: params.turn,
      answer: params.answer,
      speechMetrics: params.speechMetrics,
      videoFramesBase64: params.videoFramesBase64,
    }),
  ]);

  const overallScore = Math.round(
    techResult.technicalAccuracy * 0.32 +
      techResult.depthAndClarity * 0.24 +
      techResult.problemSolving * 0.24 +
      commResult.communication * 0.2
  );

  return {
    overallScore,
    technicalAccuracy: techResult.technicalAccuracy,
    depthAndClarity: techResult.depthAndClarity,
    problemSolving: techResult.problemSolving,
    communication: commResult.communication,
    strengths: techResult.strengths,
    improvements: commResult.improvements,
    missedKeyPoints: techResult.missedKeyPoints,
    conciseFeedback: `${techResult.report.verdict} ${commResult.conciseFeedback}`.trim(),
    nextDifficultyAdjustment: techResult.nextDifficultyAdjustment,
    videoAnalysis: commResult.videoAnalysis,
    agentReports: {
      technical: techResult.report,
      communication: commResult.report,
    },
  };
}

// ============================================================================
// AGENT 3: HUMAN-LIKE ADAPTIVE INTERVIEWER & ORCHESTRATOR AGENT
// Continuously analyzes prior Q&A + specialist agent reports — NO fixed question limit!
// ============================================================================
export async function generateAdaptiveTurnAgent(params: {
  candidateName?: string;
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  resumeProfile?: ResumeProfile;
  previousTurns: InterviewTurn[];
}): Promise<Omit<InterviewTurn, 'index'>> {
  const ai = getAiClient();
  const turnNumber = params.previousTurns.length + 1;
  const latestTurn = params.previousTurns[params.previousTurns.length - 1];

  const conversationLog = params.previousTurns
    .slice(-6)
    .map((t) => {
      const ev = t.evaluation;
      const techNote = ev?.agentReports?.technical
        ? `Technical Agent (${ev.agentReports.technical.score}/100): ${ev.agentReports.technical.verdict} | Suggested probe: ${ev.agentReports.technical.nextProbeSuggestion}`
        : `Overall: ${ev?.overallScore ?? 'N/A'}/100`;
      const commNote = ev?.agentReports?.communication
        ? `Communication Coach (${ev.agentReports.communication.score}/100): ${ev.agentReports.communication.verdict} | Suggested angle: ${ev.agentReports.communication.nextProbeSuggestion}`
        : '';
      return `Turn ${t.index + 1} [${t.agentPersona} · ${t.topic}]:
Interviewer asked: ${t.question}
Candidate replied: ${(t.answer || '').slice(0, 900)}
${techNote}
${commNote}
Missed signals: ${ev?.missedKeyPoints?.join('; ') || 'None'}
Adaptive directive: ${ev?.nextDifficultyAdjustment || 'maintain'}`;
    })
    .join('\n\n');

  const resumeContext = params.resumeProfile
    ? `Candidate Resume Dossier:
- Name: ${params.resumeProfile.candidateName} (${params.resumeProfile.yearsExperience} yrs, ${params.resumeProfile.seniorityLevel})
- Skills: ${params.resumeProfile.skills.join(', ')}
- Projects: ${params.resumeProfile.projects.map((p) => `${p.name}: ${p.highlights}`).join(' | ')}
- Gaps to verify: ${params.resumeProfile.gaps.join('; ')}
- Focus topics: ${params.resumeProfile.recommendedFocus.join('; ')}`
    : `Candidate Name: ${params.candidateName || 'Candidate'} (no resume attached).`;

  const isOpening = turnNumber === 1;

  const prompt = `You are the Lead Human Interviewer & Panel Orchestrator inside InterviewIQ.
This is an OPEN-ENDED, continuous, natural human interview (NO fixed number of questions — adapt dynamically turn by turn).

Session Profile:
- Target Role: ${params.targetRole}
- Track: ${params.track}
- Target Level: ${params.difficulty}
- Current Turn: #${turnNumber}

${resumeContext}

Recent Conversation & Multi-Agent Council Analysis:
${conversationLog || 'This is the start of the conversation.'}

CRITICAL HUMAN CONVERSATION RULES:
1. Sound genuinely like a real, experienced human interviewer speaking aloud — warm, natural, crisp, and attentive. Never sound like a robotic exam script or use clichés like "Thank you for that response. Here is question number 2."
2. Write "spokenIntro" (1-2 short natural sentences meant to be spoken aloud):
   ${
     isOpening
       ? `- Greet ${params.resumeProfile?.candidateName || params.candidateName || 'the candidate'} warmly by first name (if available), briefly introduce yourself in character, and transition smoothly into your opening question${params.resumeProfile ? ' referencing something concrete from their resume' : ''}.`
       : `- React specifically and naturally to what the candidate JUST said in Turn ${latestTurn.index + 1} (acknowledge a specific technical detail, trade-off, or story they mentioned, or gently note an area you want to unpack further), bridging organically into the next question.`
   }
3. Write "question" (1-3 crisp spoken sentences):
   ${
     isOpening
       ? `- Ask a thoughtful, realistic opening question grounded in their role${params.resumeProfile ? ' and resume experience' : ''}.`
       : `- DIRECTLY follow up on the previous answer and the Technical Agent / Communication Coach recommendations!
       - If the previous answer left a gap or hand-waved something ("probe_deeper"), dig deeper into that exact point or ask them to walk through a failure scenario.
       - If the previous answer was strong ("escalate"), raise the stakes (scale 10x, introduce a constraint, or challenge a trade-off they just proposed).
       - If a topic has been thoroughly explored for 2 consecutive turns, naturally pivot to a fresh competency (e.g., architecture, debugging, leadership, or another resume project).`
   }
4. Choose the right specialist persona ("agentPersona") for this turn (e.g., "Alex · Principal Technical Architect", "Maya · Engineering Hiring Manager", "Devon · Staff Systems Engineer", "Elena · HR & Behavioral Partner"). Keep the same interviewer for direct follow-ups on the same topic, and hand off naturally when pivoting to a new domain in Full-Loop mode.
5. Write "adaptationReason" (1 concise sentence explaining to the candidate/panel *how* the multi-agent analysis of the previous answer guided this question).
6. Provide 3-4 concise "expectedSignals" for the next evaluation.`;

  const response = await generateWithResilience(ai, {
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          agentPersona: { type: Type.STRING },
          topic: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          spokenIntro: { type: Type.STRING },
          question: { type: Type.STRING },
          adaptationReason: { type: Type.STRING },
          expectedSignals: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'agentPersona',
          'topic',
          'difficulty',
          'spokenIntro',
          'question',
          'adaptationReason',
          'expectedSignals',
        ],
      },
    },
  });

  const parsed = parseJsonResponse<{
    agentPersona: string;
    topic: string;
    difficulty: string;
    spokenIntro: string;
    question: string;
    adaptationReason: string;
    expectedSignals: string[];
  }>(response.text, 'Interviewer Agent failed to generate the next turn.');

  const persona = parsed.agentPersona || 'Maya · Engineering Hiring Manager';
  const voice = pickVoiceForPersona(persona, params.track);

  return {
    agentPersona: persona,
    voiceName: voice.voiceName,
    voiceStyle: voice.voiceStyle,
    topic: parsed.topic || params.track,
    difficulty: parsed.difficulty || params.difficulty,
    spokenIntro: parsed.spokenIntro || '',
    question: parsed.question,
    adaptationReason:
      parsed.adaptationReason ||
      (isOpening
        ? 'Opening prompt tailored to target role and candidate background.'
        : 'Follow-up adapted from multi-agent evaluation of your previous response.'),
    expectedSignals: (parsed.expectedSignals || []).slice(0, 5),
  };
}

// ============================================================================
// AGENT 4: HIRING COMMITTEE SYNTHESIZER AGENT
// ============================================================================
export async function synthesizeFinalReportAgent(params: {
  session: InterviewSession;
  resumeProfile?: ResumeProfile;
}): Promise<FinalReport> {
  const ai = getAiClient();

  const transcript = params.session.turns
    .filter((t) => t.answer)
    .map((t) => {
      const ev = t.evaluation;
      const speech = t.speechMetrics
        ? `Speech: ${t.speechMetrics.wpm} WPM, ${t.speechMetrics.fillerCount} fillers`
        : 'Written response';
      const video = ev?.videoAnalysis
        ? `Video: Posture ${ev.videoAnalysis.postureScore}, Eye Contact ${ev.videoAnalysis.eyeContactScore}, Composure ${ev.videoAnalysis.composureScore}`
        : 'No video frames';
      const multiAgent = ev?.agentReports
        ? `Technical Agent: ${ev.agentReports.technical.verdict}${ev.agentReports.communication ? ` | Communication Coach: ${ev.agentReports.communication.verdict}` : ''}`
        : '';
      return `Turn ${t.index + 1} (${t.agentPersona} · ${t.topic}):
Q: ${t.question}
A: ${t.answer?.slice(0, 900)}
Scores: Overall ${ev?.overallScore ?? 0}, Tech ${ev?.technicalAccuracy ?? 0}, Depth ${ev?.depthAndClarity ?? 0}, Problem Solving ${ev?.problemSolving ?? 0}, Comm ${ev?.communication ?? 0}
${multiAgent}
${speech} | ${video}
Missed: ${ev?.missedKeyPoints?.join('; ') || 'None'}`;
    })
    .join('\n\n');

  const prompt = `You are the Hiring Committee Synthesizer Agent for InterviewIQ.
Compile a rigorous, actionable executive interview debrief from this multi-agent adaptive interview:
- Role: ${params.session.difficulty} ${params.session.targetRole}
- Track: ${params.session.track}
- Turns Evaluated: ${params.session.turns.filter((t) => t.answer).length}
- Resume Attached: ${params.resumeProfile ? `${params.resumeProfile.candidateName} (${params.resumeProfile.skills.slice(0, 8).join(', ')})` : 'None'}

Full Session Evidence & Multi-Agent Notes:
${transcript || 'No answered turns recorded.'}

Produce a calibrated final hiring verdict ("Strong Hire", "Hire", "Lean Hire", or "Needs Preparation"), competency scores (0-100), executive summary, top strengths, priority gaps, and a concrete 5-step study roadmap.`;

  const response = await generateWithResilience(ai, {
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overallScore: { type: Type.NUMBER },
          readinessVerdict: { type: Type.STRING },
          executiveSummary: { type: Type.STRING },
          competencyScores: {
            type: Type.OBJECT,
            properties: {
              technical: { type: Type.NUMBER },
              problemSolving: { type: Type.NUMBER },
              communication: { type: Type.NUMBER },
              presentation: { type: Type.NUMBER },
              roleFit: { type: Type.NUMBER },
            },
            required: ['technical', 'problemSolving', 'communication', 'presentation', 'roleFit'],
          },
          topStrengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          priorityGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
          studyRoadmap: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                day: { type: Type.STRING },
                focus: { type: Type.STRING },
                action: { type: Type.STRING },
              },
              required: ['day', 'focus', 'action'],
            },
          },
        },
        required: [
          'overallScore',
          'readinessVerdict',
          'executiveSummary',
          'competencyScores',
          'topStrengths',
          'priorityGaps',
          'studyRoadmap',
        ],
      },
    },
  });

  const parsed = parseJsonResponse<Omit<FinalReport, 'generatedAt'>>(
    response.text,
    'Hiring Committee Agent failed to synthesize the final report.'
  );

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const validVerdicts: FinalReport['readinessVerdict'][] = [
    'Strong Hire',
    'Hire',
    'Lean Hire',
    'Needs Preparation',
  ];
  const verdict = validVerdicts.includes(parsed.readinessVerdict)
    ? parsed.readinessVerdict
    : clamp(parsed.overallScore) >= 85
      ? 'Strong Hire'
      : clamp(parsed.overallScore) >= 72
        ? 'Hire'
        : clamp(parsed.overallScore) >= 58
          ? 'Lean Hire'
          : 'Needs Preparation';

  return {
    overallScore: clamp(parsed.overallScore),
    readinessVerdict: verdict,
    executiveSummary: parsed.executiveSummary,
    competencyScores: {
      technical: clamp(parsed.competencyScores?.technical),
      problemSolving: clamp(parsed.competencyScores?.problemSolving),
      communication: clamp(parsed.competencyScores?.communication),
      presentation: clamp(parsed.competencyScores?.presentation),
      roleFit: clamp(parsed.competencyScores?.roleFit),
    },
    topStrengths: (parsed.topStrengths || []).slice(0, 5),
    priorityGaps: (parsed.priorityGaps || []).slice(0, 5),
    studyRoadmap: (parsed.studyRoadmap || []).slice(0, 5),
    generatedAt: new Date().toISOString(),
  };
}
