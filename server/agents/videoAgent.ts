import type {
  SpecialistAgentReport,
  VideoAnalysis,
  VideoPresentationTelemetry,
} from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import { validateVideoFrames } from '../services/videoService.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const VIDEO_SCHEMA = `{
  "postureScore": "number (0 to 100 — framing & seated posture stability)",
  "eyeContactScore": "number (0 to 100 — lens gaze alignment)",
  "composureScore": "number (0 to 100 — visual presentation steadiness & lighting clarity)",
  "faceVisibility": "Clearly Visible | Partially Visible | Not Visible",
  "gazeDirection": "Camera-Aligned | Slightly Off-Axis | Frequently Looking Away",
  "headMovement": "Steady | Moderate | Frequent Movement",
  "framingQuality": "string (short objective assessment of camera angle and lighting)",
  "summary": "string (1-2 objective sentences strictly about video framing, visibility, gaze alignment, and lighting)",
  "tips": ["string (2-3 practical camera, lighting, or gaze framing tips)"]
}`;

export interface VideoAnalyzerResult {
  videoAnalysis: VideoAnalysis;
  report: SpecialistAgentReport;
}

export async function runVideoAnalyzerAgent(params: {
  userId: string;
  sessionId?: string;
  turnIndex: number;
  rawFrames: string[];
  rawTelemetry?: VideoPresentationTelemetry;
}): Promise<VideoAnalyzerResult | null> {
  const validated = validateVideoFrames(params.rawFrames, params.rawTelemetry);
  if (validated.frames.length === 0) {
    return null;
  }

  const meta = getAgentMetadata('video_analyzer');

  const userPrompt = `Objective Video Presentation Review (Permission-Granted Webcam Capture):
- Frames Provided: ${validated.frames.length}
- Measured Lighting Hint: ${validated.telemetry.brightnessLevel || 'not specified'}
- Camera Resolution: ${validated.telemetry.cameraResolution || 'standard'}
- Face Visibility Ratio (client frame check): ${
    validated.telemetry.faceVisibleRatio !== undefined
      ? `${Math.round(validated.telemetry.faceVisibleRatio * 100)}%`
      : 'evaluate directly from frames'
  }

Inspect ONLY observable video presentation indicators:
1. Face visibility and framing in the camera viewport.
2. Gaze direction relative to the camera lens.
3. Head movement stability across frames and seated framing.
4. Lighting clarity.

STRICT PROHIBITION: Do NOT infer or speculate about intelligence, honesty, truthfulness, personality traits, or inner confidence from facial appearance.`;

  const result = await executeTrackedAgent<any>({
    agentId: 'video_analyzer',
    userId: params.userId,
    sessionId: params.sessionId,
    inputSummary: {
      turnIndex: params.turnIndex,
      frameCount: validated.frames.length,
      cameraResolution: validated.telemetry.cameraResolution || 'webcam',
    },
    summarizeResult: (data) => ({
      preview: `Face: ${data?.faceVisibility || 'Checked'} · Gaze: ${
        data?.gazeDirection || 'Assessed'
      } · Framing ${Number(data?.postureScore) || 0}/100.`,
      outputSummary: {
        faceVisibility: data?.faceVisibility,
        gazeDirection: data?.gazeDirection,
        headMovement: data?.headMovement,
        postureScore: data?.postureScore,
        eyeContactScore: data?.eyeContactScore,
      },
    }),
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: VIDEO_SCHEMA,
        images: validated.frames,
        preferFast: true,
      }),
  });

  const raw = result.data || {};
  const clamp = (v: unknown, fb = 75) =>
    Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(v)) ? Number(v) : fb)));

  const postureScore = clamp(raw.postureScore);
  const eyeContactScore = clamp(raw.eyeContactScore);
  const composureScore = clamp(raw.composureScore);
  const compositeScore = Math.round((postureScore + eyeContactScore + composureScore) / 3);

  const validFace = ['Clearly Visible', 'Partially Visible', 'Not Visible'] as const;
  const validGaze = ['Camera-Aligned', 'Slightly Off-Axis', 'Frequently Looking Away'] as const;
  const validHead = ['Steady', 'Moderate', 'Frequent Movement'] as const;

  const videoAnalysis: VideoAnalysis = {
    postureScore,
    eyeContactScore,
    composureScore,
    faceVisibility: validFace.includes(raw.faceVisibility) ? raw.faceVisibility : 'Clearly Visible',
    gazeDirection: validGaze.includes(raw.gazeDirection) ? raw.gazeDirection : 'Camera-Aligned',
    headMovement: validHead.includes(raw.headMovement) ? raw.headMovement : 'Steady',
    framingQuality: String(raw.framingQuality || 'Balanced camera framing.'),
    summary: String(raw.summary || 'Objective camera framing and gaze indicators evaluated.'),
    tips: Array.isArray(raw.tips) ? raw.tips.map(String).slice(0, 3) : [],
  };

  return {
    videoAnalysis,
    report: {
      agentId: 'video_analyzer',
      agentName: meta.name,
      focusArea: 'Face Visibility, Gaze & Framing',
      score: compositeScore,
      verdict: `${videoAnalysis.faceVisibility} · ${videoAnalysis.gazeDirection} · ${videoAnalysis.headMovement}`,
      observations: [videoAnalysis.summary, ...videoAnalysis.tips].slice(0, 3),
      nextProbeSuggestion: 'Maintain steady eye-level camera alignment during explanations.',
      providerUsed: result.provider,
    },
  };
}
