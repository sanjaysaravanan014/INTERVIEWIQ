import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { WebSocketServer, type WebSocket } from 'ws';
import { store, sanitizeUser } from './server/store.ts';
import { synthesizeSpeechAgent, transcribeSpeechAgent } from './server/geminiAgents.ts';
import { interviewOrchestrator } from './server/orchestrator/interviewOrchestrator.ts';
import {
  AGENT_REGISTRY,
  getAgentCardsForUser,
  getAgentDetailForUser,
} from './server/agents/registry.ts';
import {
  getProviderConfigurationStatus,
  testFreeAiConnection,
  updateRuntimeConfig,
} from './server/services/grokClient.ts';
import { createRateLimiter } from './server/services/rateLimiter.ts';
import { eventBus } from './server/services/eventBus.ts';
import type {
  AgentId,
  AnalyticsOverview,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  ResumeProfile,
  SpeechMetrics,
  VoiceAccent,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL = '24h';

interface AuthPayload {
  sub: string;
  email: string;
}

interface AuthenticatedRequest extends Request {
  authUserId?: string;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB max
    files: 1,
  },
});

function signToken(userId: string, email: string): string {
  return jwt.sign({ sub: userId, email }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
    const user = store.findUserById(decoded.sub);
    if (!user) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    req.authUserId = user.id;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

function formatError(err: unknown): { status: number; message: string } {
  let msg = err instanceof Error ? err.message : 'Unexpected server error.';
  // Unwrap JSON-formatted SDK error payloads
  if (msg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.error?.message) {
        msg = String(parsed.error.message);
      } else if (parsed?.message) {
        msg = String(parsed.message);
      }
    } catch {
      // keep original message
    }
  }

  if (msg.includes('GROK_API_KEY')) {
    return {
      status: 503,
      message:
        'GROK_API_KEY is not configured. Open Settings > Secrets, add GROK_API_KEY from console.x.ai, and restart the server (or switch Engine Mode to Gemini in Multi-Agent AI System).',
    };
  }
  if (msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 503,
      message: 'AI API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('MODEL_TIMEOUT')
  ) {
    return {
      status: 503,
      message: 'The AI model is experiencing a brief traffic spike. Please retry in a few seconds.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'AI API rate limit reached temporarily. Please retry in a moment.',
    };
  }
  return { status: 500, message: msg };
}

function buildAnalytics(sessions: InterviewSession[]): AnalyticsOverview {
  const completed = sessions.filter((s) => s.status === 'completed');
  const answeredTurns = sessions.flatMap((s) => s.turns.filter((t) => t.evaluation));

  const averageScore = answeredTurns.length
    ? Math.round(
        answeredTurns.reduce((sum, t) => sum + (t.evaluation?.overallScore ?? 0), 0) /
          answeredTurns.length
      )
    : 0;

  const voiceTurns = answeredTurns.filter(
    (t) => t.speechMetrics && t.speechMetrics.mode === 'voice' && t.speechMetrics.wpm > 0
  );
  const averageWpm = voiceTurns.length
    ? Math.round(
        voiceTurns.reduce((sum, t) => sum + (t.speechMetrics?.wpm ?? 0), 0) / voiceTurns.length
      )
    : 0;

  const averageFillerRate = voiceTurns.length
    ? Number(
        (
          voiceTurns.reduce((sum, t) => sum + (t.speechMetrics?.fillerCount ?? 0), 0) /
          voiceTurns.length
        ).toFixed(1)
      )
    : 0;

  const orderedSessions = [...sessions]
    .filter((s) => s.turns.some((t) => t.evaluation))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const scoreTrend = orderedSessions.map((s, idx) => {
    const scored = s.turns.filter((t) => t.evaluation);
    const overall =
      s.finalReport?.overallScore ??
      Math.round(
        scored.reduce((acc, t) => acc + (t.evaluation?.overallScore ?? 0), 0) / scored.length
      );
    const technical =
      s.finalReport?.competencyScores.technical ??
      Math.round(
        scored.reduce((acc, t) => acc + (t.evaluation?.technicalAccuracy ?? 0), 0) / scored.length
      );
    const communication =
      s.finalReport?.competencyScores.communication ??
      Math.round(
        scored.reduce((acc, t) => acc + (t.evaluation?.communication ?? 0), 0) / scored.length
      );
    return {
      label: `Session ${idx + 1}`,
      date: new Date(s.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      overall,
      technical,
      communication,
    };
  });

  const avgDim = (picker: (t: (typeof answeredTurns)[number]) => number) =>
    answeredTurns.length
      ? Math.round(answeredTurns.reduce((sum, t) => sum + picker(t), 0) / answeredTurns.length)
      : 0;

  const videoTurns = answeredTurns.filter((t) => t.evaluation?.videoAnalysis);
  const presentationAvg = videoTurns.length
    ? Math.round(
        videoTurns.reduce((sum, t) => {
          const v = t.evaluation!.videoAnalysis!;
          return sum + (v.postureScore + v.eyeContactScore + v.composureScore) / 3;
        }, 0) / videoTurns.length
      )
    : avgDim((t) => t.evaluation?.communication ?? 0);

  const competencyAverages = [
    { subject: 'Technical', score: avgDim((t) => t.evaluation?.technicalAccuracy ?? 0), fullMark: 100 },
    { subject: 'Depth & Clarity', score: avgDim((t) => t.evaluation?.depthAndClarity ?? 0), fullMark: 100 },
    { subject: 'Problem Solving', score: avgDim((t) => t.evaluation?.problemSolving ?? 0), fullMark: 100 },
    { subject: 'Communication', score: avgDim((t) => t.evaluation?.communication ?? 0), fullMark: 100 },
    { subject: 'Presentation', score: presentationAvg, fullMark: 100 },
  ];

  const trackMap = new Map<string, { sessions: number; scoreSum: number; count: number }>();
  for (const s of sessions) {
    const entry = trackMap.get(s.track) ?? { sessions: 0, scoreSum: 0, count: 0 };
    entry.sessions += 1;
    const scored = s.turns.filter((t) => t.evaluation);
    if (scored.length > 0) {
      const sessionAvg =
        s.finalReport?.overallScore ??
        scored.reduce((sum, t) => sum + (t.evaluation?.overallScore ?? 0), 0) / scored.length;
      entry.scoreSum += sessionAvg;
      entry.count += 1;
    }
    trackMap.set(s.track, entry);
  }

  const trackBreakdown = Array.from(trackMap.entries()).map(([track, data]) => ({
    track,
    sessions: data.sessions,
    avgScore: data.count > 0 ? Math.round(data.scoreSum / data.count) : 0,
  }));

  return {
    totalSessions: sessions.length,
    completedSessions: completed.length,
    totalQuestionsAnswered: answeredTurns.length,
    averageScore,
    averageWpm,
    averageFillerRate,
    scoreTrend,
    competencyAverages,
    trackBreakdown,
  };
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Basic security headers compatible with iframe embedding
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Health check ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // --- Auth Routes ---
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { name, email, password, roleTitle } = req.body ?? {};
      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Please provide your full name (at least 2 characters).' });
        return;
      }
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      if (store.findUserByEmail(normalizedEmail)) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = store.createUser({
        id: crypto.randomUUID(),
        name: name.trim().slice(0, 80),
        email: normalizedEmail,
        roleTitle:
          typeof roleTitle === 'string' && roleTitle.trim()
            ? roleTitle.trim().slice(0, 80)
            : 'Software Engineer',
        passwordHash,
        createdAt: new Date().toISOString(),
      });

      const token = signToken(user.id, user.email);
      res.status(201).json({ token, user });
    } catch (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string') {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const existing = store.findUserByEmail(email);
      if (!existing) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const ok = await bcrypt.compare(password, existing.passwordHash);
      if (!ok) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const user = sanitizeUser(existing);
      const token = signToken(user.id, user.email);
      res.json({ token, user });
    } catch (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/auth/guest', async (req: Request, res: Response) => {
    try {
      const roleTitle =
        typeof req.body?.roleTitle === 'string' && req.body.roleTitle.trim()
          ? req.body.roleTitle.trim().slice(0, 80)
          : 'Senior Full-Stack Engineer';

      const id = crypto.randomUUID();
      const guestEmail = `guest-${id.slice(0, 8)}@interviewiq.local`;
      const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 8);
      const user = store.createUser({
        id,
        name: 'Guest Candidate',
        email: guestEmail,
        roleTitle,
        isGuest: true,
        passwordHash,
        createdAt: new Date().toISOString(),
      });

      const token = signToken(user.id, user.email);
      res.status(201).json({ token, user });
    } catch (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const existing = store.findUserById(req.authUserId!);
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUser(existing) });
  });

  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'ai',
  });
  const ttsRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyPrefix: 'tts',
  });

  // --- Multi-Agent System & Job Queue Routes ---
  app.get('/api/agents/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      provider: getProviderConfigurationStatus(),
      agents: getAgentCardsForUser(req.authUserId!),
      jobs: store.listJobsByUser(req.authUserId!),
    });
  });

  app.get('/api/agents/:agentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const agentId = String(req.params.agentId) as AgentId;
    if (!AGENT_REGISTRY.some((a) => a.id === agentId)) {
      res.status(404).json({ error: 'Unknown agent ID.' });
      return;
    }
    res.json(getAgentDetailForUser(req.authUserId!, agentId));
  });

  app.post('/api/agents/config', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const primaryModel =
      typeof req.body?.primaryModel === 'string' ? req.body.primaryModel.trim() : undefined;
    const fastModel =
      typeof req.body?.fastModel === 'string' ? req.body.fastModel.trim() : undefined;

    const provider = updateRuntimeConfig({ primaryModel, fastModel });
    res.json({ provider });
  });

  app.post(
    '/api/agents/test-connection',
    requireAuth,
    aiRateLimiter,
    async (_req: AuthenticatedRequest, res: Response) => {
      const result = await testFreeAiConnection();
      res.status(result.connected ? 200 : 503).json(result);
    }
  );

  app.get('/api/jobs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ jobs: store.listJobsByUser(req.authUserId!) });
  });

  app.get('/api/jobs/:taskId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const job = store.findJobById(String(req.params.taskId));
    if (!job || job.userId !== req.authUserId) {
      res.status(404).json({ error: 'Background task not found.' });
      return;
    }
    res.json({ job });
  });

  // --- Resume Analysis Routes (Sync + Async Background Queue) ---
  app.get('/api/resumes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ resumes: store.listResumesByUser(req.authUserId!) });
  });

  app.post(
    '/api/resumes/analyze',
    requireAuth,
    aiRateLimiter,
    upload.single('resumeFile'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetRole =
          typeof req.body?.targetRole === 'string' && req.body.targetRole.trim()
            ? req.body.targetRole.trim().slice(0, 100)
            : 'Software Engineer';

        const pastedText =
          typeof req.body?.resumeText === 'string' ? req.body.resumeText.trim() : '';

        const profile = await interviewOrchestrator.analyzeResumeSync({
          userId: req.authUserId!,
          targetRole,
          file: req.file,
          pastedText,
        });

        res.status(201).json({ resume: profile });
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/resumes/analyze-async',
    requireAuth,
    aiRateLimiter,
    upload.single('resumeFile'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetRole =
          typeof req.body?.targetRole === 'string' && req.body.targetRole.trim()
            ? req.body.targetRole.trim().slice(0, 100)
            : 'Software Engineer';

        const pastedText =
          typeof req.body?.resumeText === 'string' ? req.body.resumeText.trim() : '';

        if (!req.file && pastedText.length < 40) {
          res.status(400).json({
            error: 'Please upload a resume file or paste at least 40 characters of resume text.',
          });
          return;
        }

        const job = interviewOrchestrator.enqueueResumeAnalysis({
          userId: req.authUserId!,
          targetRole,
          file: req.file,
          pastedText,
        });

        res.status(202).json({ job });
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.delete('/api/resumes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const deleted = store.deleteResume(String(req.params.id), req.authUserId!);
    if (!deleted) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Interview Session Routes ---
  app.get('/api/interviews', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ interviews: store.listInterviewsByUser(req.authUserId!) });
  });

  app.get('/api/interviews/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const session = store.findInterviewById(String(req.params.id));
    if (!session || session.userId !== req.authUserId) {
      res.status(404).json({ error: 'Interview session not found.' });
      return;
    }
    res.json({ interview: session });
  });

  // --- Human Voice Synthesis Route (Gemini TTS) ---
  const validVoiceAccents: VoiceAccent[] = ['indian-female', 'indian-male', 'global'];

  app.post('/api/tts', requireAuth, ttsRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 2000) {
        res.status(400).json({ error: 'Provide text between 1 and 2000 characters for speech synthesis.' });
        return;
      }
      const voiceName = typeof req.body?.voiceName === 'string' ? req.body.voiceName : undefined;
      const style = typeof req.body?.style === 'string' ? req.body.style : undefined;
      const voiceAccent: VoiceAccent = validVoiceAccents.includes(req.body?.voiceAccent)
        ? req.body.voiceAccent
        : 'indian-female';
      const audio = await synthesizeSpeechAgent({ text, voiceName, style, voiceAccent });
      res.json(audio);
    } catch (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
    }
  });

  // --- Speech-to-Text Route (Gemini STT) ---
  app.post('/api/stt', requireAuth, aiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      if (!audioBase64) {
        res.status(400).json({ error: 'Provide non-empty audioBase64 for speech transcription.' });
        return;
      }
      // ~10MB binary audio max (~13.7MB base64)
      if (Buffer.byteLength(audioBase64, 'utf8') > 14 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio payload exceeds the 10MB maximum size.' });
        return;
      }
      const rawMimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const mimeType = rawMimeType || 'audio/webm';

      const result = await transcribeSpeechAgent({ audioBase64, mimeType });
      res.json(result);
    } catch (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post(
    '/api/interviews/start',
    requireAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const validTracks: InterviewTrack[] = [
          'Technical',
          'System Design',
          'HR & Behavioral',
          'Full-Loop',
        ];
        const validLevels: DifficultyLevel[] = ['Junior', 'Mid-Level', 'Senior', 'Staff'];

        const targetRole =
          typeof req.body?.targetRole === 'string' && req.body.targetRole.trim()
            ? req.body.targetRole.trim().slice(0, 100)
            : 'Full-Stack Software Engineer';

        const track: InterviewTrack = validTracks.includes(req.body?.track)
          ? req.body.track
          : 'Full-Loop';

        const difficulty: DifficultyLevel = validLevels.includes(req.body?.difficulty)
          ? req.body.difficulty
          : 'Senior';

        const rawDuration = Number(req.body?.durationMinutes);
        const durationMinutes =
          Number.isFinite(rawDuration) && rawDuration > 0
            ? Math.max(5, Math.min(120, Math.round(rawDuration)))
            : 20;

        const voiceAccent: VoiceAccent = validVoiceAccents.includes(req.body?.voiceAccent)
          ? req.body.voiceAccent
          : 'indian-female';

        let resumeProfile: ResumeProfile | undefined;
        if (typeof req.body?.resumeId === 'string' && req.body.resumeId.trim()) {
          const candidateResume = store.findResumeById(req.body.resumeId.trim());
          if (candidateResume && candidateResume.userId === req.authUserId) {
            resumeProfile = candidateResume;
          }
        }

        const authUser = store.findUserById(req.authUserId!);
        const candidateName =
          resumeProfile?.candidateName ||
          (authUser && !authUser.isGuest ? authUser.name : undefined);

        const session = await interviewOrchestrator.startInterviewSession({
          userId: req.authUserId!,
          candidateName,
          targetRole,
          track,
          difficulty,
          resumeProfile,
          durationMinutes,
          voiceAccent,
        });

        res.status(201).json({ interview: session });
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/interviews/:id/answer',
    requireAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const session = store.findInterviewById(String(req.params.id));
        if (!session || session.userId !== req.authUserId) {
          res.status(404).json({ error: 'Interview session not found.' });
          return;
        }
        if (session.status === 'completed') {
          res.status(400).json({ error: 'This interview session is already completed.' });
          return;
        }

        const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim() : '';
        if (answer.length < 5) {
          res.status(400).json({ error: 'Please provide a more complete answer before submitting.' });
          return;
        }

        const speechMetrics: SpeechMetrics | undefined = req.body?.speechMetrics
          ? {
              durationSeconds: Math.max(0, Number(req.body.speechMetrics.durationSeconds) || 0),
              wordCount: Math.max(0, Number(req.body.speechMetrics.wordCount) || 0),
              wpm: Math.max(0, Number(req.body.speechMetrics.wpm) || 0),
              fillerCount: Math.max(0, Number(req.body.speechMetrics.fillerCount) || 0),
              fillerWords: Array.isArray(req.body.speechMetrics.fillerWords)
                ? req.body.speechMetrics.fillerWords.slice(0, 12).map(String)
                : [],
              longPauseCount: Math.max(0, Number(req.body.speechMetrics.longPauseCount) || 0),
              longestPauseSeconds: Math.max(
                0,
                Number(req.body.speechMetrics.longestPauseSeconds) || 0
              ),
              mode: req.body.speechMetrics.mode === 'voice' ? 'voice' : 'text',
            }
          : undefined;

        const resumeProfile = session.resumeId ? store.findResumeById(session.resumeId) : undefined;
        const authUser = store.findUserById(req.authUserId!);
        const candidateName =
          resumeProfile?.candidateName ||
          (authUser && !authUser.isGuest ? authUser.name : undefined);

        const outcome = await interviewOrchestrator.processCandidateAnswer({
          userId: req.authUserId!,
          session,
          answer,
          speechMetrics,
          resumeProfile,
          candidateName,
        });

        res.json(outcome);
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/interviews/:id/complete',
    requireAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const session = store.findInterviewById(String(req.params.id));
        if (!session || session.userId !== req.authUserId) {
          res.status(404).json({ error: 'Interview session not found.' });
          return;
        }

        const answeredCount = session.turns.filter((t) => Boolean(t.answer)).length;
        if (answeredCount === 0) {
          res.status(400).json({ error: 'Answer at least one question before completing the interview.' });
          return;
        }

        const resumeProfile = session.resumeId ? store.findResumeById(session.resumeId) : undefined;
        const completed = await interviewOrchestrator.completeInterviewSync({
          userId: req.authUserId!,
          session,
          resumeProfile,
        });

        res.json({ interview: completed });
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/interviews/:id/complete-async',
    requireAuth,
    aiRateLimiter,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const session = store.findInterviewById(String(req.params.id));
        if (!session || session.userId !== req.authUserId) {
          res.status(404).json({ error: 'Interview session not found.' });
          return;
        }

        const answeredCount = session.turns.filter((t) => Boolean(t.answer)).length;
        if (answeredCount === 0) {
          res.status(400).json({ error: 'Answer at least one question before completing the interview.' });
          return;
        }

        const job = interviewOrchestrator.enqueueFinalReport({
          userId: req.authUserId!,
          sessionId: session.id,
        });

        res.status(202).json({ job });
      } catch (err) {
        const { status, message } = formatError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.delete('/api/interviews/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const deleted = store.deleteInterview(String(req.params.id), req.authUserId!);
    if (!deleted) {
      res.status(404).json({ error: 'Interview session not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Performance Analytics Route ---
  app.get('/api/analytics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const sessions = store.listInterviewsByUser(req.authUserId!);
    res.json({ analytics: buildAnalytics(sessions) });
  });

  // --- Multer / JSON Error Handler ---
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `File upload error: ${err.message}` });
      return;
    }
    if (err) {
      const { status, message } = formatError(err);
      res.status(status).json({ error: message });
      return;
    }
    next();
  });

  // --- Frontend Serving ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);

  // Authenticated WebSocket server on /ws for live agent statuses, background jobs & interview events
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const userSockets = new Map<string, Set<WebSocket>>();

  wss.on('connection', (ws, req) => {
    try {
      const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      const token = reqUrl.searchParams.get('token') || '';
      const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
      const user = store.findUserById(decoded.sub);
      if (!user) {
        ws.close(1008, 'Unauthorized');
        return;
      }

      let set = userSockets.get(user.id);
      if (!set) {
        set = new Set();
        userSockets.set(user.id, set);
      }
      set.add(ws);

      ws.send(
        JSON.stringify({
          type: 'ws:connected',
          agents: getAgentCardsForUser(user.id),
          jobs: store.listJobsByUser(user.id),
        })
      );

      ws.on('close', () => {
        const bucket = userSockets.get(user.id);
        if (bucket) {
          bucket.delete(ws);
          if (bucket.size === 0) userSockets.delete(user.id);
        }
      });
    } catch {
      ws.close(1008, 'Invalid token');
    }
  });

  eventBus.subscribe((event) => {
    const sockets = userSockets.get(event.userId);
    if (!sockets || sockets.size === 0) return;
    const payload = JSON.stringify(event);
    for (const sock of sockets) {
      if (sock.readyState === sock.OPEN) {
        sock.send(payload);
      }
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`InterviewIQ server running on http://0.0.0.0:${PORT} (REST + WebSocket /ws)`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
