import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  Square,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api.ts';
import type {
  BackgroundJob,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  InterviewTurn,
  ResumeProfile,
  SpeechMetrics,
  VoiceAccent,
} from '../types.ts';

interface LiveInterviewViewProps {
  session: InterviewSession | null;
  resumes: ResumeProfile[];
  defaultRole: string;
  onSessionUpdated: (session: InterviewSession) => void;
  onStartNew: (config: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeId?: string;
    durationMinutes?: number;
    voiceAccent?: VoiceAccent;
  }) => Promise<void>;
  onResetSession: () => void;
}

const FILLER_REGEX = /\b(um+|uh+|like|basically|actually|literally|you know|sort of|kind of)\b/gi;
const TRACKS: InterviewTrack[] = ['Full-Loop', 'Technical', 'System Design', 'HR & Behavioral'];
const LEVELS: DifficultyLevel[] = ['Junior', 'Mid-Level', 'Senior', 'Staff'];
const DURATION_PRESETS = [10, 15, 20, 30, 45, 60];
const VOICE_ACCENT_OPTIONS: { value: VoiceAccent; label: string; shortLabel: string }[] = [
  { value: 'indian-female', label: 'Indian English · Female (Ananya)', shortLabel: 'Indian Female' },
  { value: 'indian-male', label: 'Indian English · Male (Arjun)', shortLabel: 'Indian Male' },
  { value: 'global', label: 'Global English (Neutral)', shortLabel: 'Global English' },
];

function resolveVoiceNameForAccent(accent: VoiceAccent, fallbackVoice?: string): string {
  if (accent === 'indian-male') {
    return fallbackVoice === 'Charon' || fallbackVoice === 'Fenrir' || fallbackVoice === 'Puck'
      ? fallbackVoice
      : 'Charon';
  }
  if (accent === 'indian-female') {
    return fallbackVoice === 'Kore' || fallbackVoice === 'Zephyr' || fallbackVoice === 'Puck'
      ? fallbackVoice
      : 'Kore';
  }
  return fallbackVoice || 'Kore';
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

function computeSpeechMetrics(
  text: string,
  durationSeconds: number,
  usedVoice: boolean,
  longPauseCount = 0,
  longestPauseSeconds = 0
): SpeechMetrics {
  const words = text.trim() ? text.trim().split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const wpm =
    usedVoice && durationSeconds >= 3
      ? Math.round((wordCount / durationSeconds) * 60)
      : 0;
  const matches = text.match(FILLER_REGEX) || [];
  const uniqueFillers = Array.from(new Set(matches.map((m) => m.toLowerCase())));
  return {
    durationSeconds,
    wordCount,
    wpm,
    fillerCount: matches.length,
    fillerWords: uniqueFillers,
    longPauseCount: usedVoice ? longPauseCount : 0,
    longestPauseSeconds: usedVoice ? Math.round(longestPauseSeconds * 10) / 10 : 0,
    mode: usedVoice ? 'voice' : 'text',
  };
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const barColor =
    value >= 80 ? 'bg-emerald-600' : value >= 65 ? 'bg-[#0F766E]' : 'bg-amber-500';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600">{label}</span>
        <span className="font-mono tabular-nums text-slate-900 font-medium">{value}</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full rounded-full ${barColor} transition-all duration-300`}
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
    </div>
  );
}

function getFullSpokenText(turn: InterviewTurn): string {
  return [turn.spokenIntro?.trim(), turn.question.trim()].filter(Boolean).join(' ');
}

export function LiveInterviewView({
  session,
  resumes,
  defaultRole,
  onSessionUpdated,
  onStartNew,
  onResetSession,
}: LiveInterviewViewProps) {
  // Setup state (when no session active)
  const [targetRole, setTargetRole] = useState(defaultRole || 'Senior Full-Stack Engineer');
  const [track, setTrack] = useState<InterviewTrack>('Full-Loop');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Senior');
  const [durationMinutes, setDurationMinutes] = useState<number>(20);
  const [voiceAccent, setVoiceAccent] = useState<VoiceAccent>('indian-female');
  const [resumeId, setResumeId] = useState<string>(resumes[0]?.id || '');
  const [starting, setStarting] = useState(false);

  // Voice playback state (Gemini Human TTS)
  const [liveVoiceAccent, setLiveVoiceAccent] = useState<VoiceAccent>(
    session?.voiceAccent || 'indian-female'
  );
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  // Live candidate response state
  const [answerText, setAnswerText] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [usedVoiceThisTurn, setUsedVoiceThisTurn] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionElapsedSeconds, setSessionElapsedSeconds] = useState(0);
  const [longPauseCount, setLongPauseCount] = useState(0);
  const [longestPauseSeconds, setLongestPauseSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completionJob, setCompletionJob] = useState<BackgroundJob | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSignals, setShowSignals] = useState(false);
  const [showQuestionPlan, setShowQuestionPlan] = useState(false);
  const [showIdealAnswer, setShowIdealAnswer] = useState(false);
  const [expandedReportTurn, setExpandedReportTurn] = useState<number | null>(null);
  const [reviewTurnIndex, setReviewTurnIndex] = useState<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recorderMimeTypeRef = useRef<string>('audio/webm');
  const speechRecognitionFailedRef = useRef<boolean>(false);
  const capturedViaRecognitionRef = useRef<boolean>(false);
  const suppressTranscriptionRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speechRequestIdRef = useRef<number>(0);
  const audioUrlCacheRef = useRef<Map<string, string>>(new Map());
  const lastSpokenTurnKeyRef = useRef<string | null>(null);
  const lastSpeechEventAtRef = useRef<number | null>(null);
  const longPauseCountRef = useRef<number>(0);
  const longestPauseSecondsRef = useRef<number>(0);

  useEffect(() => {
    if (!resumeId && resumes.length > 0) {
      setResumeId(resumes[0].id);
    }
  }, [resumes, resumeId]);

  useEffect(() => {
    if (session?.voiceAccent) {
      setLiveVoiceAccent(session.voiceAccent);
    }
  }, [session?.id, session?.voiceAccent]);

  const activeTurn = session ? session.turns[session.turns.length - 1] : null;
  const answeredTurns = useMemo(
    () => (session ? session.turns.filter((t) => Boolean(t.answer)) : []),
    [session]
  );

  const stopAiAudio = useCallback(() => {
    speechRequestIdRef.current += 1;
    if (activeAudioRef.current) {
      activeAudioRef.current.onplay = null;
      activeAudioRef.current.onended = null;
      activeAudioRef.current.onerror = null;
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    activeUtteranceRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setAiSpeaking(false);
    setVoiceLoading(false);
  }, []);

  const speakTurnAloud = useCallback(
    async (turn: InterviewTurn, cacheKey: string, accentOverride?: VoiceAccent) => {
      stopAiAudio();
      const requestId = speechRequestIdRef.current;
      setVoiceNotice(null);
      const spokenText = getFullSpokenText(turn);
      if (!spokenText) return;

      const effectiveAccent = accentOverride || liveVoiceAccent;
      const effectiveVoiceName = resolveVoiceNameForAccent(effectiveAccent, turn.voiceName);
      const accentedCacheKey = `${cacheKey}:${effectiveAccent}`;

      const speakWithBrowserSynthesis = (notice?: string) => {
        if (speechRequestIdRef.current !== requestId) return;
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          setAiSpeaking(false);
          setVoiceNotice('Voice playback unavailable right now.');
          return;
        }

        if (notice) {
          setVoiceNotice(notice);
        }

        const synth = window.speechSynthesis;
        if (synth.paused) {
          synth.resume();
        }

        const utterance = new SpeechSynthesisUtterance(spokenText);
        const isIndian = effectiveAccent.startsWith('indian');
        const isFemale = effectiveAccent.endsWith('female');
        utterance.lang = isIndian ? 'en-IN' : 'en-US';

        const voices = synth.getVoices();
        if (voices.length > 0) {
          const langMatches = voices.filter((v) =>
            isIndian
              ? v.lang.toLowerCase().includes('en-in') || /india|rishi|veena|heera|neerja|prabhat/i.test(v.name)
              : v.lang.toLowerCase().startsWith('en-us')
          );
          const pool = langMatches.length > 0 ? langMatches : voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
          const genderRegex = isFemale
            ? /female|woman|veena|heera|neerja|samantha|aria|jenny|zira|karen/i
            : /male|man|rishi|prabhat|david|guy|mark|alex|daniel/i;
          const naturalRegex = /natural|neural|google/i;
          const preferred =
            pool.find((v) => naturalRegex.test(v.name) && genderRegex.test(v.name)) ||
            pool.find((v) => naturalRegex.test(v.name)) ||
            pool.find((v) => genderRegex.test(v.name)) ||
            pool[0];
          if (preferred) {
            utterance.voice = preferred;
          }
        }

        utterance.rate = 0.96;
        utterance.onstart = () => {
          if (speechRequestIdRef.current !== requestId) return;
          setAiSpeaking(true);
        };
        utterance.onend = () => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          if (speechRequestIdRef.current !== requestId) return;
          setAiSpeaking(false);
        };
        utterance.onerror = (event) => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          if (speechRequestIdRef.current !== requestId) return;
          setAiSpeaking(false);
          if (event.error === 'interrupted' || event.error === 'canceled') {
            return;
          }
          if (event.error === 'not-allowed') {
            setVoiceNotice('Browser blocked autoplay — click Play Voice to listen.');
          } else {
            setVoiceNotice('Voice playback unavailable right now.');
          }
        };

        activeUtteranceRef.current = utterance;
        synth.speak(utterance);
      };

      const playBlobUrl = async (url: string, cacheKeyToEvict?: string): Promise<boolean> => {
        if (speechRequestIdRef.current !== requestId) return false;
        const audio = new Audio(url);
        activeAudioRef.current = audio;

        return new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            resolve(ok);
          };

          audio.onplay = () => {
            if (speechRequestIdRef.current !== requestId) {
              audio.pause();
              return;
            }
            setAiSpeaking(true);
            finish(true);
          };

          audio.onended = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            if (speechRequestIdRef.current === requestId) {
              setAiSpeaking(false);
            }
            finish(true);
          };

          audio.onerror = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            if (speechRequestIdRef.current === requestId) {
              setAiSpeaking(false);
            }
            if (cacheKeyToEvict) {
              audioUrlCacheRef.current.delete(cacheKeyToEvict);
              URL.revokeObjectURL(url);
            }
            if (!settled) {
              finish(false);
            }
          };

          audio.play().then(
            () => finish(true),
            (err: unknown) => {
              if (activeAudioRef.current === audio) {
                activeAudioRef.current = null;
              }
              if (speechRequestIdRef.current !== requestId) {
                finish(true);
                return;
              }
              setAiSpeaking(false);
              const errName = err instanceof DOMException ? err.name : '';
              if (errName === 'NotAllowedError') {
                // Keep cached URL so clicking Play Voice plays Gemini audio immediately
                setVoiceNotice('Browser blocked autoplay — click Play Voice to listen.');
                finish(true);
                return;
              }
              if (cacheKeyToEvict) {
                audioUrlCacheRef.current.delete(cacheKeyToEvict);
                URL.revokeObjectURL(url);
              }
              finish(false);
            }
          );
        });
      };

      const cached = audioUrlCacheRef.current.get(accentedCacheKey);
      if (cached) {
        const played = await playBlobUrl(cached, accentedCacheKey);
        if (played || speechRequestIdRef.current !== requestId) {
          return;
        }
      }

      setVoiceLoading(true);
      try {
        const { audioBase64, mimeType } = await api.synthesizeSpeech({
          text: spokenText,
          voiceName: effectiveVoiceName,
          style: turn.voiceStyle,
          voiceAccent: effectiveAccent,
        });

        if (speechRequestIdRef.current !== requestId) {
          return;
        }

        const normalizedMime = (mimeType || 'audio/wav').trim();
        const rawBaseMime = normalizedMime.split(';')[0].trim().toLowerCase();
        const baseMime =
          rawBaseMime === 'audio/wave' || rawBaseMime === 'audio/x-wav' ? 'audio/wav' : rawBaseMime;
        const isRawPcm = /^audio\/(l16|pcm|x-raw)/i.test(baseMime);
        const probe = new Audio();
        const canPlay =
          !isRawPcm &&
          Boolean(audioBase64) &&
          (baseMime === 'audio/wav' || probe.canPlayType(baseMime) !== '');

        if (!canPlay) {
          setVoiceLoading(false);
          speakWithBrowserSynthesis('Using browser voice fallback (unsupported audio format).');
          return;
        }

        const binary = atob(audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: normalizedMime });
        const objectUrl = URL.createObjectURL(blob);
        audioUrlCacheRef.current.set(accentedCacheKey, objectUrl);
        setVoiceLoading(false);

        const played = await playBlobUrl(objectUrl, accentedCacheKey);
        if (!played && speechRequestIdRef.current === requestId) {
          speakWithBrowserSynthesis('Using browser voice fallback (audio playback failed).');
        }
      } catch {
        if (speechRequestIdRef.current !== requestId) {
          return;
        }
        setVoiceLoading(false);
        speakWithBrowserSynthesis('Using browser voice fallback (Gemini TTS unavailable).');
      }
    },
    [stopAiAudio, liveVoiceAccent]
  );

  // Stop media and cleanup cached object URLs on unmount
  useEffect(() => {
    const cache = audioUrlCacheRef.current;
    return () => {
      suppressTranscriptionRef.current = true;
      void stopVoiceCapture(false);
      stopAiAudio();
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, [stopAiAudio]);

  // Track total interview session duration while in progress
  useEffect(() => {
    if (!session || session.status !== 'in_progress') {
      return;
    }
    const startedMs = new Date(session.createdAt).getTime();
    const updateClock = () => {
      const diff = Number.isFinite(startedMs)
        ? Math.max(0, Math.floor((Date.now() - startedMs) / 1000))
        : 0;
      setSessionElapsedSeconds(diff);
    };
    updateClock();
    const interval = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(interval);
  }, [session?.id, session?.status, session?.createdAt]);

  // Reset per-turn composer and auto-speak new interviewer turn like a live human
  useEffect(() => {
    setAnswerText('');
    setInterimTranscript('');
    setElapsedSeconds(0);
    setLongPauseCount(0);
    setLongestPauseSeconds(0);
    longPauseCountRef.current = 0;
    longestPauseSecondsRef.current = 0;
    lastSpeechEventAtRef.current = null;
    setUsedVoiceThisTurn(false);
    setShowSignals(false);
    setShowIdealAnswer(false);
    setError(null);

    if (session && session.status === 'in_progress' && activeTurn && !activeTurn.answer) {
      const turnKey = `${session.id}:${activeTurn.index}`;
      if (autoSpeak && lastSpokenTurnKeyRef.current !== turnKey) {
        lastSpokenTurnKeyRef.current = turnKey;
        void speakTurnAloud(activeTurn, turnKey);
      }
    }
  }, [session?.id, session?.status, activeTurn?.index, activeTurn?.answer, autoSpeak, speakTurnAloud]);

  async function startVoiceCapture() {
    // Interruption behavior: stop interviewer voice as soon as candidate starts speaking
    stopAiAudio();
    setMediaNotice(null);
    setError(null);
    speechRecognitionFailedRef.current = false;
    capturedViaRecognitionRef.current = false;
    suppressTranscriptionRef.current = false;
    recordedChunksRef.current = [];

    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    let micStream: MediaStream | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = micStream;
      } catch {
        micStream = null;
      }
    }

    let recorderStarted = false;
    if (micStream && typeof MediaRecorder !== 'undefined') {
      try {
        const candidateTypes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const preferredMime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? candidateTypes.find((t) => MediaRecorder.isTypeSupported(t))
            : undefined;
        const recorder = preferredMime
          ? new MediaRecorder(micStream, { mimeType: preferredMime })
          : new MediaRecorder(micStream);
        recorderMimeTypeRef.current = recorder.mimeType || preferredMime || 'audio/webm';
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };
        recorder.start(250);
        mediaRecorderRef.current = recorder;
        recorderStarted = true;
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    if (!SpeechRecognitionCtor && !recorderStarted) {
      if (micStream) {
        micStream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      setMediaNotice(
        'Live browser speech transcription and microphone recording are unavailable in this browser. Type your response below.'
      );
      return;
    }

    if (micStream) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(micStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        audioCtxRef.current = ctx;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const updateMeter = () => {
          if (!audioCtxRef.current) return;
          analyser.getByteFrequencyData(dataArray);
          const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
          setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
          rafRef.current = requestAnimationFrame(updateMeter);
        };
        updateMeter();
      } catch {
        // Level meter is optional
      }
    }

    lastSpeechEventAtRef.current = Date.now();
    setIsRecording(true);
    setUsedVoiceThisTurn(true);

    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);

    if (!SpeechRecognitionCtor) {
      setMediaNotice('Voice recording active (AI transcription on stop)...');
      return;
    }

    try {
      const recognition = new (SpeechRecognitionCtor as new () => SpeechRecognitionInstance)();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = liveVoiceAccent.startsWith('indian') ? 'en-IN' : 'en-US';

      recognition.onresult = (event) => {
        const now = Date.now();
        if (lastSpeechEventAtRef.current !== null) {
          const pauseSeconds = (now - lastSpeechEventAtRef.current) / 1000;
          if (pauseSeconds >= 2.5) {
            longPauseCountRef.current += 1;
            setLongPauseCount(longPauseCountRef.current);
            if (pauseSeconds > longestPauseSecondsRef.current) {
              longestPauseSecondsRef.current = pauseSeconds;
              setLongestPauseSeconds(pauseSeconds);
            }
          }
        }
        lastSpeechEventAtRef.current = now;

        let finalText = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalText += piece + ' ';
          } else {
            interim += piece;
          }
        }
        if (finalText.trim()) {
          capturedViaRecognitionRef.current = true;
          setAnswerText((prev) => (prev ? `${prev.trim()} ${finalText.trim()}` : finalText.trim()));
        }
        setInterimTranscript(interim);
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'network' || ev.error === 'service-not-allowed') {
          speechRecognitionFailedRef.current = true;
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            setMediaNotice('Voice recording active (AI transcription on stop)...');
          } else {
            setMediaNotice(
              `Microphone transcription paused (${ev.error}). You can continue typing or restart voice.`
            );
          }
          return;
        }
        if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            setMediaNotice('Voice recording active (AI transcription on stop)...');
          } else {
            setMediaNotice(
              `Microphone transcription paused (${ev.error}). You can continue typing or restart voice.`
            );
          }
        }
      };

      recognition.onend = () => {
        setInterimTranscript('');
        // Keep recording active if MediaRecorder fallback is running
        if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
          setIsRecording(false);
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      speechRecognitionFailedRef.current = true;
      if (recorderStarted) {
        setMediaNotice('Voice recording active (AI transcription on stop)...');
      } else {
        setIsRecording(false);
        setMediaNotice('Unable to initialize microphone capture. You can type your response below.');
      }
    }
  }

  async function stopVoiceCapture(shouldTranscribe = true): Promise<string> {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
    setIsRecording(false);
    setInterimTranscript('');

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;

    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const prevOnStop = recorder.onstop;
        recorder.onstop = (ev) => {
          if (typeof prevOnStop === 'function') {
            prevOnStop.call(recorder, ev);
          }
          resolve();
        };
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      });
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    const needsStt =
      shouldTranscribe &&
      !suppressTranscriptionRef.current &&
      (speechRecognitionFailedRef.current || !capturedViaRecognitionRef.current);

    const chunks = recordedChunksRef.current;
    recordedChunksRef.current = [];

    if (!needsStt || chunks.length === 0) {
      return '';
    }

    const rawMime = recorderMimeTypeRef.current || 'audio/webm';
    const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
    const blob = new Blob(chunks, { type: cleanMime });
    if (blob.size === 0) {
      return '';
    }

    setTranscribingAudio(true);
    setMediaNotice('Transcribing your voice response with AI...');
    try {
      const audioBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = result.indexOf(',');
          if (commaIdx === -1) {
            reject(new Error('Failed to encode audio recording'));
            return;
          }
          resolve(result.slice(commaIdx + 1));
        };
        reader.onerror = () => reject(new Error('Failed to read audio recording'));
        reader.readAsDataURL(blob);
      });

      const { transcript } = await api.transcribeSpeech({
        audioBase64,
        mimeType: cleanMime,
      });
      const cleaned = transcript.trim();
      if (cleaned) {
        setAnswerText((prev) => (prev ? `${prev.trim()} ${cleaned}` : cleaned));
        setMediaNotice(null);
        return cleaned;
      }
      setMediaNotice('No speech detected in recording. You can try again or type your response.');
      return '';
    } catch {
      setMediaNotice('AI transcription failed. You can retry voice or type your response.');
      return '';
    } finally {
      setTranscribingAudio(false);
    }
  }

  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStarting(true);
    const clampedMinutes = Math.min(120, Math.max(5, Math.round(Number(durationMinutes) || 20)));
    try {
      await onStartNew({
        targetRole,
        track,
        difficulty,
        resumeId: resumeId || undefined,
        durationMinutes: clampedMinutes,
        voiceAccent,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start interview.');
    } finally {
      setStarting(false);
    }
  }

  async function handleSubmitAnswer() {
    if (!session || !activeTurn) return;
    const transcribedOnStop = isRecording ? await stopVoiceCapture(true) : '';
    stopAiAudio();
    const baseAnswer = `${answerText} ${interimTranscript}`.trim();
    const combinedAnswer =
      transcribedOnStop && !baseAnswer.includes(transcribedOnStop)
        ? `${baseAnswer} ${transcribedOnStop}`.trim()
        : baseAnswer;
    if (combinedAnswer.length < 5) {
      setError('Speak or write a complete response before submitting.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const speechMetrics = computeSpeechMetrics(
        combinedAnswer,
        elapsedSeconds,
        usedVoiceThisTurn,
        longPauseCountRef.current,
        longestPauseSecondsRef.current
      );

      const res = await api.submitAnswer(session.id, {
        answer: combinedAnswer,
        speechMetrics,
      });

      onSessionUpdated(res.interview);
      setReviewTurnIndex(activeTurn.index);
      setShowIdealAnswer(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multi-agent evaluation failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteInterview() {
    if (!session) return;
    suppressTranscriptionRef.current = true;
    void stopVoiceCapture(false);
    stopAiAudio();
    setError(null);
    setCompleting(true);
    setCompletionJob(null);

    try {
      const { job } = await api.completeInterviewAsync(session.id);
      setCompletionJob(job);

      for (let attempt = 0; attempt < 90; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        const polled = await api.getJob(job.taskId);
        setCompletionJob(polled.job);

        if (polled.job.status === 'completed') {
          const { interview } = await api.getInterview(session.id);
          onSessionUpdated(interview);
          setCompletionJob(null);
          return;
        }
        if (polled.job.status === 'failed') {
          throw new Error(polled.job.error || 'Background report generation failed.');
        }
      }

      // Fallback if polling exceeded timeout
      const { interview } = await api.getInterview(session.id);
      if (interview.status === 'completed') {
        onSessionUpdated(interview);
      } else {
        throw new Error('Report synthesis is still running in the background. Check Multi-Agent AI tab.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate final report.');
    } finally {
      setCompleting(false);
      setCompletionJob(null);
    }
  }

  const liveMetrics = useMemo(
    () =>
      computeSpeechMetrics(
        `${answerText} ${interimTranscript}`.trim(),
        elapsedSeconds,
        usedVoiceThisTurn,
        longPauseCount,
        longestPauseSeconds
      ),
    [answerText, interimTranscript, elapsedSeconds, usedVoiceThisTurn, longPauseCount, longestPauseSeconds]
  );

  // 1. Setup Mode (no session selected)
  if (!session) {
    return (
      <div className="max-w-3xl space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Start Interactive Voice Interview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            No fixed question script. Our human-voice interviewer listens to every answer, coordinates
            parallel specialist agents, and dynamically decides what to probe next until you finish.
          </p>
        </div>

        <form
          onSubmit={handleStartSession}
          className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 sm:p-8 space-y-6"
        >
          <div>
            <label htmlFor="li-role" className="block text-xs font-medium text-slate-700 mb-1.5">
              Target Role
            </label>
            <input
              id="li-role"
              type="text"
              required
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">Interview Track</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TRACKS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTrack(t)}
                  className={`h-10 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    track === t
                      ? 'bg-teal-50 border-teal-600/40 text-teal-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="li-level" className="block text-xs font-medium text-slate-700 mb-1.5">
                Seniority Level
              </label>
              <select
                id="li-level"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              >
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="li-voice" className="block text-xs font-medium text-slate-700 mb-1.5">
                Interviewer Voice
              </label>
              <select
                id="li-voice"
                value={voiceAccent}
                onChange={(e) => setVoiceAccent(e.target.value as VoiceAccent)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              >
                {VOICE_ACCENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="li-duration" className="text-xs font-medium text-slate-700">
                  Interview Duration (Minutes)
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  Manual 5–120 min
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {DURATION_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDurationMinutes(mins)}
                    className={`h-9 px-2.5 rounded-lg text-xs font-mono tabular-nums border transition-colors ${
                      durationMinutes === mins
                        ? 'bg-teal-50 border-teal-600/40 text-teal-800 font-medium'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
                <div className="flex items-center gap-1.5 ml-auto">
                  <input
                    id="li-duration"
                    type="number"
                    min={5}
                    max={120}
                    step={1}
                    value={durationMinutes}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setDurationMinutes(Number.isFinite(val) ? val : 20);
                    }}
                    onBlur={() =>
                      setDurationMinutes((prev) =>
                        Math.min(120, Math.max(5, Math.round(prev || 20)))
                      )
                    }
                    className="w-16 h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono tabular-nums text-slate-900 text-right focus:outline-none focus:border-[#0F766E]"
                  />
                  <span className="text-xs text-slate-500">min</span>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="li-resume" className="block text-xs font-medium text-slate-700 mb-1.5">
                Resume Profile (Optional)
              </label>
              <select
                id="li-resume"
                value={resumeId}
                onChange={(e) => setResumeId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              >
                <option value="">No resume attached</option>
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.candidateName} — {r.fileName} ({r.targetRole})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-500">
            <div>
              <div className="font-medium text-slate-900">Multi-Agent AI Panel ($0.00)</div>
              <p className="mt-0.5">Question Generator, AI Interviewer, Evaluator &amp; Speech Coaches.</p>
            </div>
            <div>
              <div className="font-medium text-slate-900">Natural Indian Voice</div>
              <p className="mt-0.5">Authentic Indian English Female &amp; Male voices via Gemini TTS.</p>
            </div>
            <div>
              <div className="font-medium text-slate-900">Time-Aware Pacing</div>
              <p className="mt-0.5">Live countdown timer adapts interview pacing to your chosen minutes.</p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={starting}
            className="h-10 px-6 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-semibold text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            {starting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Connecting to Interview Panel...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Enter Live Interview Room</span>
              </>
            )}
          </button>
        </form>
      </div>
    );
  }

  // 2. Completed Session Final Performance Dashboard (Agent 7)
  if (session.status === 'completed' && session.finalReport) {
    const report = session.finalReport;
    const radarData = [
      { subject: 'Technical', score: report.competencyScores.technical },
      { subject: 'Problem Solving', score: report.competencyScores.problemSolving },
      { subject: 'Communication', score: report.competencyScores.communication },
      { subject: 'Presentation', score: report.competencyScores.presentation },
      { subject: 'Role Fit', score: report.competencyScores.roleFit },
    ];

    const questionChartData =
      report.questionWiseMarks && report.questionWiseMarks.length > 0
        ? report.questionWiseMarks.map((q) => ({
            label: `Q${q.turnIndex + 1}`,
            topic: q.topic,
            scoreOutOf10: q.scoreOutOf10,
            overallScore: q.overallScore,
          }))
        : answeredTurns.map((t) => ({
            label: `Q${t.index + 1}`,
            topic: t.topic,
            scoreOutOf10:
              t.evaluation?.scoreOutOf10 ??
              Math.round(((t.evaluation?.overallScore ?? 0) / 10) * 10) / 10,
            overallScore: t.evaluation?.overallScore ?? 0,
          }));

    const technicalScore =
      report.technicalKnowledgeScore ?? report.competencyScores.technical;
    const commScore =
      report.communicationScore ?? report.competencyScores.communication;
    const relevanceScore =
      report.answerRelevanceScore ??
      Math.round(
        answeredTurns.reduce(
          (sum, t) => sum + (t.evaluation?.relevanceScore ?? t.evaluation?.overallScore ?? 0),
          0
        ) / Math.max(1, answeredTurns.length)
      );

    const verdictColor =
      report.readinessVerdict === 'Strong Hire' || report.readinessVerdict === 'Hire'
        ? 'text-emerald-700'
        : report.readinessVerdict === 'Lean Hire'
          ? 'text-amber-700'
          : 'text-rose-700';

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">
              Final Performance Dashboard (Agent 7) · {session.track} · {session.difficulty} ·{' '}
              <span className="font-mono tabular-nums">{answeredTurns.length} turns evaluated</span>
              {report.modelUsed ? ` · ${report.modelUsed}` : ''}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {session.targetRole}
            </h1>
          </div>
          <button
            type="button"
            onClick={onResetSession}
            className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Start Another Interview
          </button>
        </div>

        {/* 4 Core KPI Score Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
            <div className="text-xs text-slate-500">Overall Interview Score</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                {report.overallScore}
              </span>
              <span className="text-xs text-slate-400 font-mono">/100</span>
            </div>
            <div className={`mt-1 text-xs font-semibold ${verdictColor}`}>
              {report.readinessVerdict}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
            <div className="text-xs text-slate-500">Technical Knowledge</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold font-mono tabular-nums text-[#0F766E]">
                {technicalScore}
              </span>
              <span className="text-xs text-slate-400 font-mono">/100</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">Domain accuracy &amp; depth</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
            <div className="text-xs text-slate-500">Communication Score</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold font-mono tabular-nums text-emerald-700">
                {commScore}
              </span>
              <span className="text-xs text-slate-400 font-mono">/100</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">Structure, pace &amp; clarity</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
            <div className="text-xs text-slate-500">Answer Relevance</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                {relevanceScore}
              </span>
              <span className="text-xs text-slate-400 font-mono">/100</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">Directness &amp; completeness</div>
          </div>
        </div>

        {/* Historical Comparison Banner */}
        {report.historicalComparison && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <TrendingUp className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Historical Performance Comparison
                </div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {report.historicalComparison.trendSummary}
                </p>
              </div>
            </div>
            {report.historicalComparison.scoreDelta !== null && (
              <div className="shrink-0 text-right">
                <div className="text-xs text-slate-500">
                  vs {report.historicalComparison.previousSessionCount} prior session(s)
                </div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums ${
                    report.historicalComparison.scoreDelta >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {report.historicalComparison.scoreDelta >= 0 ? '+' : ''}
                  {report.historicalComparison.scoreDelta} pts
                </div>
              </div>
            )}
          </div>
        )}

        {/* Executive Summary + Competency Radar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-6">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Executive Summary</h2>
              <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                {report.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
              <div>
                <h3 className="text-xs font-semibold text-emerald-700 mb-2">Top Strengths</h3>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                  {report.topStrengths.map((s, idx) => (
                    <li key={idx}>• {s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-amber-700 mb-2">
                  Weaknesses &amp; Priority Gaps
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                  {(report.weaknesses && report.weaknesses.length > 0
                    ? report.weaknesses
                    : report.priorityGaps
                  ).map((g, idx) => (
                    <li key={idx}>• {g}</li>
                  ))}
                </ul>
              </div>
            </div>

            {report.recommendedTopics && report.recommendedTopics.length > 0 && (
              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-[#0F766E] mb-1.5">
                  Recommended Study Topics
                </h3>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {report.recommendedTopics.join(' · ')}
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-6 flex flex-col">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">Competency Profile</h2>
            <div className="flex-1 min-h-[260px]">
              <ResponsiveContainer width="100%" height={260}>
                <RadarChart data={radarData} outerRadius="72%">
                  <PolarGrid stroke="#E2E8F0" />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: '#475569', fontSize: 11 }} />
                  <PolarRadiusAxis
                    angle={90}
                    domain={[0, 100]}
                    tick={{ fill: '#475569', fontSize: 10 }}
                  />
                  <Radar
                    name="Score"
                    dataKey="score"
                    stroke="#0F766E"
                    fill="#0D9488"
                    fillOpacity={0.25}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#0F172A',
                    }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Question-Wise Marks Bar Chart */}
        {questionChartData.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Question-Wise Marks (/10)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Score distribution across every evaluated interview turn.
                </p>
              </div>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={questionChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 10]} tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#0F172A',
                    }}
                    formatter={(val) => [val !== undefined ? `${val} / 10` : '—', 'Score']}
                  />
                  <Bar dataKey="scoreOutOf10" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {questionChartData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          entry.scoreOutOf10 >= 8
                            ? '#0F766E'
                            : entry.scoreOutOf10 >= 6.5
                              ? '#0D9488'
                              : '#D97706'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Recommended Learning Resources */}
        {report.learningResources && report.learningResources.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-base font-semibold text-slate-900">Recommended Learning Resources</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {report.learningResources.map((res, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{res.topic}</span>
                    <span className="text-xs font-medium text-[#0F766E]">{res.resourceType}</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{res.recommendation}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Study Roadmap */}
        {report.studyRoadmap.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Targeted Preparation Roadmap
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="py-3 px-6 font-medium">Milestone</th>
                    <th className="py-3 px-4 font-medium">Focus Area</th>
                    <th className="py-3 px-6 font-medium">Concrete Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {report.studyRoadmap.map((step, i) => (
                    <tr key={i}>
                      <td className="py-3.5 px-6 font-mono text-xs font-medium text-[#0F766E] whitespace-nowrap">
                        {step.day}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {step.focus}
                      </td>
                      <td className="py-3.5 px-6 text-xs text-slate-700 leading-relaxed">
                        {step.action}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Per-Question Transcript, Concepts, Ideal Answer & Multi-Agent Audit */}
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Conversation Transcript, Ideal Answers &amp; Multi-Agent Audit
          </h2>
          <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl shadow-xs">
            {answeredTurns.map((turn) => {
              const score10 =
                turn.evaluation?.scoreOutOf10 ??
                Math.round(((turn.evaluation?.overallScore ?? 0) / 10) * 10) / 10;
              const isExpanded = expandedReportTurn === turn.index;

              return (
                <div key={turn.index} className="p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs text-slate-500">
                      Turn {turn.index + 1} · {turn.agentPersona} · {turn.topic} · {turn.difficulty}
                    </div>
                    {turn.evaluation && (
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-mono tabular-nums font-semibold text-[#0F766E]">
                          {score10}/10
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          ({turn.evaluation.overallScore}/100)
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {turn.spokenIntro && (
                      <p className="text-xs text-slate-500 italic">{turn.spokenIntro}</p>
                    )}
                    <p className="text-sm font-medium text-slate-900 leading-relaxed">
                      {turn.question}
                    </p>
                  </div>
                  <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-4 leading-relaxed">
                    {turn.answer}
                  </div>
                  {turn.evaluation && (
                    <div className="space-y-4 pt-1">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <ScoreBar label="Technical" value={turn.evaluation.technicalAccuracy} />
                        <ScoreBar
                          label="Relevance"
                          value={turn.evaluation.relevanceScore ?? turn.evaluation.depthAndClarity}
                        />
                        <ScoreBar
                          label="Completeness"
                          value={turn.evaluation.completenessScore ?? turn.evaluation.problemSolving}
                        />
                        <ScoreBar label="Communication" value={turn.evaluation.communication} />
                      </div>

                      {((turn.evaluation.correctConcepts && turn.evaluation.correctConcepts.length > 0) ||
                        (turn.evaluation.incorrectExplanations &&
                          turn.evaluation.incorrectExplanations.length > 0)) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 text-xs">
                          <div>
                            <div className="font-semibold text-emerald-700 mb-1">
                              Correct Concepts
                            </div>
                            <ul className="space-y-1 text-slate-700">
                              {(turn.evaluation.correctConcepts || []).map((c, idx) => (
                                <li key={idx}>• {c}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="font-semibold text-rose-700 mb-1">
                              Incorrect / Missing Explanations
                            </div>
                            <ul className="space-y-1 text-slate-700">
                              {[
                                ...(turn.evaluation.incorrectExplanations || []),
                                ...(turn.evaluation.missedKeyPoints || []),
                              ]
                                .slice(0, 4)
                                .map((c, idx) => (
                                  <li key={idx}>• {c}</li>
                                ))}
                            </ul>
                          </div>
                        </div>
                      )}

                      {turn.evaluation.idealAnswer && (
                        <div className="pt-2 border-t border-slate-200">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReportTurn(isExpanded ? null : turn.index)
                            }
                            className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] inline-flex items-center gap-1.5"
                          >
                            <span>{isExpanded ? 'Hide Ideal Answer' : 'View Ideal Answer & Coaching'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {isExpanded && (
                            <div className="mt-2.5 p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                              <div className="font-semibold text-slate-900">Ideal Answer</div>
                              <p className="text-slate-700 leading-relaxed">
                                {turn.evaluation.idealAnswer}
                              </p>
                              {turn.evaluation.improvementExplanation && (
                                <p className="text-slate-600 pt-1">
                                  How to improve: {turn.evaluation.improvementExplanation}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {turn.evaluation.agentReports && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200 text-xs">
                          <div>
                            <div className="font-semibold text-[#0F766E]">
                              {turn.evaluation.agentReports.technical.agentName} ·{' '}
                              <span className="font-mono">
                                {turn.evaluation.agentReports.technical.score}/100
                              </span>
                            </div>
                            <p className="mt-1 text-slate-700 leading-relaxed">
                              {turn.evaluation.agentReports.technical.verdict}
                            </p>
                          </div>
                          {turn.evaluation.agentReports.communication && (
                            <div>
                              <div className="font-semibold text-emerald-700">
                                {turn.evaluation.agentReports.communication.agentName} ·{' '}
                                <span className="font-mono">
                                  {turn.evaluation.agentReports.communication.score}/100
                                </span>
                              </div>
                              <p className="mt-1 text-slate-700 leading-relaxed">
                                {turn.evaluation.agentReports.communication.verdict}
                              </p>
                            </div>
                          )}
                          {turn.evaluation.agentReports.video && (
                            <div>
                              <div className="font-semibold text-sky-700">
                                {turn.evaluation.agentReports.video.agentName} ·{' '}
                                <span className="font-mono">
                                  {turn.evaluation.agentReports.video.score}/100
                                </span>
                              </div>
                              <p className="mt-1 text-slate-700 leading-relaxed">
                                {turn.evaluation.agentReports.video.verdict}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 3. Active Open-Ended Interactive Human Voice Studio
  const latestEvaluatedTurn =
    reviewTurnIndex !== null
      ? session.turns[reviewTurnIndex]
      : answeredTurns[answeredTurns.length - 1] || null;

  const currentTurnKey = activeTurn ? `${session.id}:${activeTurn.index}` : '';
  const scheduledDurationMinutes = session.durationMinutes ?? 20;
  const totalScheduledSeconds = scheduledDurationMinutes * 60;
  const remainingSeconds = Math.max(0, totalScheduledSeconds - sessionElapsedSeconds);
  const isTimeWarning = remainingSeconds > 0 && remainingSeconds <= 120;
  const isTimeUp = remainingSeconds === 0;

  return (
    <div className="space-y-6">
      {/* Top Session Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            {session.track} · {session.difficulty} ·{' '}
            <span className="font-mono tabular-nums text-slate-900 font-medium">
              {scheduledDurationMinutes}m scheduled
            </span>{' '}
            ·{' '}
            <span className="font-mono tabular-nums text-slate-900 font-medium">
              {answeredTurns.length} {answeredTurns.length === 1 ? 'turn' : 'turns'} analyzed
            </span>
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            {session.targetRole}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            title={`Elapsed ${formatClock(sessionElapsedSeconds)} of ${scheduledDurationMinutes} minutes`}
            className={`h-9 px-3 rounded-lg border text-xs inline-flex items-center gap-2 font-mono tabular-nums ${
              isTimeUp
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : isTimeWarning
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-white border-slate-200 text-slate-700 shadow-2xs'
            }`}
          >
            <Clock
              className={`w-3.5 h-3.5 ${
                isTimeUp
                  ? 'text-rose-600'
                  : isTimeWarning
                    ? 'text-amber-600'
                    : 'text-[#0F766E]'
              }`}
            />
            <span>
              {isTimeUp
                ? "Time's Up"
                : `${formatClock(remainingSeconds)} left`}
            </span>
            <span className="text-slate-400">/ {scheduledDurationMinutes}m</span>
          </div>

          <select
            aria-label="Interviewer Voice Accent"
            value={liveVoiceAccent}
            onChange={(e) => {
              const nextAccent = e.target.value as VoiceAccent;
              setLiveVoiceAccent(nextAccent);
              if (activeTurn && !activeTurn.answer) {
                void speakTurnAloud(activeTurn, currentTurnKey, nextAccent);
              }
            }}
            className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:border-[#0F766E]"
          >
            {VOICE_ACCENT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.shortLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const next = !autoSpeak;
              setAutoSpeak(next);
              if (!next) stopAiAudio();
            }}
            className={`h-9 px-3.5 rounded-lg text-xs font-medium border transition-colors inline-flex items-center gap-2 whitespace-nowrap ${
              autoSpeak
                ? 'bg-teal-50 border-teal-600/40 text-teal-800'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{autoSpeak ? 'Auto-Speak On' : 'Auto-Speak Off'}</span>
          </button>

          {answeredTurns.length > 0 && (
            <button
              type="button"
              onClick={handleCompleteInterview}
              disabled={completing || submitting}
              className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-semibold text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              {completing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing Report...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>End &amp; Generate Hiring Report</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Non-Blocking Scheduled Time Reached Banner */}
      {isTimeUp && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-rose-800">
            Your scheduled{' '}
            <span className="font-mono font-semibold">{scheduledDurationMinutes}-minute</span>{' '}
            interview duration has finished. You can submit your current response or wrap up now for your final hiring report.
          </span>
          {answeredTurns.length > 0 && (
            <button
              type="button"
              onClick={handleCompleteInterview}
              disabled={completing || submitting}
              className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              End &amp; Generate Hiring Report
            </button>
          )}
        </div>
      )}

      {/* Async Background Completion Progress Bar */}
      {completing && completionJob && (
        <div className="p-4 rounded-xl bg-white border border-teal-200 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-teal-800 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
              <span>Agent 7 (Feedback Generator): {completionJob.stage}</span>
            </span>
            <span className="font-mono tabular-nums text-slate-600">
              {completionJob.progress}% · {completionJob.taskId.slice(0, 8)}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full bg-[#0F766E] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(8, completionJob.progress))}%` }}
            />
          </div>
        </div>
      )}

      {/* Collapsible Agent 2 Personalized Question Bank */}
      {session.generatedQuestionBank && session.generatedQuestionBank.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowQuestionPlan((prev) => !prev)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
          >
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Agent 2 Personalized Question Plan ({session.generatedQuestionBank.length} tailored prompts)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Technical, HR, Project-Based &amp; Scenario-Based roadmap adapting live to your responses.
              </div>
            </div>
            {showQuestionPlan ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>
          {showQuestionPlan && (
            <div className="border-t border-slate-200 divide-y divide-slate-200">
              {session.generatedQuestionBank.map((item, idx) => (
                <div key={item.id || idx} className="px-5 py-3.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[#0F766E]">
                      {idx + 1}. {item.category} · {item.topic}
                    </span>
                    <span className="font-mono text-slate-500">{item.difficulty}</span>
                  </div>
                  <p className="text-slate-900 leading-relaxed">{item.question}</p>
                  <p className="text-slate-500">{item.rationale}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {answeredTurns.length >= 4 && (
        <div className="px-4 py-3 rounded-lg bg-teal-50/70 border border-teal-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-700">
            The multi-agent panel has gathered strong evidence across{' '}
            <span className="font-mono font-semibold text-[#0F766E]">{answeredTurns.length}</span> turns. You
            can keep conversing as long as you like, or wrap up anytime for your full hiring debrief.
          </span>
          <button
            type="button"
            onClick={handleCompleteInterview}
            disabled={completing || submitting}
            className="text-[#0F766E] hover:text-[#115E59] font-semibold whitespace-nowrap"
          >
            Finish Now
          </button>
        </div>
      )}

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Human Interviewer Stage + Response Composer + Multi-Agent Council */}
        <div className="lg:col-span-8 space-y-6">
          {/* Active Human Interviewer Turn */}
          {activeTurn && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
              {/* Interviewer Presence Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-slate-900">
                      {activeTurn.agentPersona}
                    </span>
                    <span
                      title={activeTurn.voiceStyle || 'Gemini Natural Voice'}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-[11px] font-medium text-teal-800"
                    >
                      <Volume2 className="w-3 h-3 text-[#0F766E]" />
                      <span>
                        {resolveVoiceNameForAccent(liveVoiceAccent, activeTurn.voiceName)} · Natural Voice
                      </span>
                    </span>
                    {aiSpeaking && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#0F766E] font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] animate-pulse" />
                        <span>Speaking</span>
                      </span>
                    )}
                    {voiceLoading && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Preparing voice...</span>
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    Turn{' '}
                    <span className="font-mono tabular-nums text-slate-900 font-medium">
                      #{activeTurn.index + 1}
                    </span>{' '}
                    · {activeTurn.topic} · {activeTurn.difficulty}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {aiSpeaking ? (
                    <button
                      type="button"
                      onClick={stopAiAudio}
                      className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop Voice</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void speakTurnAloud(activeTurn, currentTurnKey)}
                      disabled={voiceLoading}
                      className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      {voiceLoading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3 h-3" />
                      )}
                      <span>Play Voice</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Conversational Spoken Message */}
              <div className="space-y-3">
                {activeTurn.spokenIntro && (
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {activeTurn.spokenIntro}
                  </p>
                )}
                <p className="text-base sm:text-lg font-medium text-slate-900 leading-relaxed">
                  {activeTurn.question}
                </p>
                {activeTurn.adaptationReason && (
                  <p className="text-xs text-slate-500 pt-1">
                    Panel context: {activeTurn.adaptationReason}
                  </p>
                )}
              </div>

              {voiceNotice && (
                <div className="text-xs text-amber-700">{voiceNotice}</div>
              )}

              {/* Candidate Voice / Text Reply Composer */}
              <div className="space-y-3 pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="answer-box" className="text-xs font-medium text-slate-700">
                    Your Reply (Speak naturally or type · Ctrl/Cmd + Enter to send)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowSignals((v) => !v)}
                    className="text-xs text-slate-500 hover:text-slate-800 transition-colors whitespace-nowrap"
                  >
                    {showSignals ? 'Hide Hints' : 'Show Rubric Hints'}
                  </button>
                </div>

                {showSignals && activeTurn.expectedSignals.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                    <div className="font-medium text-slate-800">
                      Signals the specialist council is listening for:
                    </div>
                    {activeTurn.expectedSignals.map((sig, i) => (
                      <div key={i}>• {sig}</div>
                    ))}
                  </div>
                )}

                <textarea
                  id="answer-box"
                  rows={6}
                  value={
                    interimTranscript
                      ? `${answerText}${answerText ? ' ' : ''}${interimTranscript}`
                      : answerText
                  }
                  onChange={(e) => {
                    setInterimTranscript('');
                    setAnswerText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitting) {
                      e.preventDefault();
                      void handleSubmitAnswer();
                    }
                  }}
                  placeholder="Click Speak Answer to reply with your voice, or type your answer here..."
                  className="w-full p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F766E] leading-relaxed resize-y"
                />
              </div>

              {mediaNotice && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  {mediaNotice}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
                >
                  {error}
                </div>
              )}

              {submitting && (
                <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 flex items-center gap-3 text-xs text-teal-800">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#0F766E]" />
                  <span>
                    Multi-agent council running in parallel: Technical Depth Agent + Communication
                    Coach analyzing your reply, then crafting the next spoken follow-up...
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isRecording) {
                        void stopVoiceCapture(true);
                      } else {
                        void startVoiceCapture();
                      }
                    }}
                    disabled={submitting || transcribingAudio}
                    className={`h-10 px-4 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50 ${
                      isRecording
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {transcribingAudio ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Transcribing...</span>
                      </>
                    ) : isRecording ? (
                      <>
                        <MicOff className="w-4 h-4" />
                        <span>Stop Microphone</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        <span>Speak Answer</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSubmitAnswer}
                  disabled={submitting || transcribingAudio || (!isRecording && !answerText.trim() && !interimTranscript.trim())}
                  className="h-10 px-5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-semibold text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Agents Analyzing...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Reply</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Live Multi-Agent Analysis Council Panel */}
          {latestEvaluatedTurn?.evaluation && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Multi-Agent Analysis · Turn {latestEvaluatedTurn.index + 1}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Next-Turn Adaptation:{' '}
                    <span className="text-[#0F766E] font-medium">
                      {latestEvaluatedTurn.evaluation.nextDifficultyAdjustment === 'escalate'
                        ? 'Escalating Rigor'
                        : latestEvaluatedTurn.evaluation.nextDifficultyAdjustment === 'probe_deeper'
                          ? 'Probing Gap Deeper'
                          : 'Expanding Competency Coverage'}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#0F766E]">
                    {latestEvaluatedTurn.evaluation.scoreOutOf10 ??
                      Math.round((latestEvaluatedTurn.evaluation.overallScore / 10) * 10) / 10}
                    <span className="text-xs font-normal text-slate-400"> / 10</span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    {latestEvaluatedTurn.evaluation.overallScore}/100 overall
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <ScoreBar
                  label="Technical"
                  value={latestEvaluatedTurn.evaluation.technicalAccuracy}
                />
                <ScoreBar
                  label="Relevance"
                  value={
                    latestEvaluatedTurn.evaluation.relevanceScore ??
                    latestEvaluatedTurn.evaluation.depthAndClarity
                  }
                />
                <ScoreBar
                  label="Completeness"
                  value={
                    latestEvaluatedTurn.evaluation.completenessScore ??
                    latestEvaluatedTurn.evaluation.problemSolving
                  }
                />
                <ScoreBar
                  label="Communication"
                  value={latestEvaluatedTurn.evaluation.communication}
                />
              </div>

              {/* Parallel Specialist Agent Verdicts (Agents 4, 5, 6) */}
              {latestEvaluatedTurn.evaluation.agentReports && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                  {/* Agent 4: Answer Evaluator */}
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[#0F766E]">
                        {latestEvaluatedTurn.evaluation.agentReports.technical.agentName}
                      </h3>
                      <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                        {latestEvaluatedTurn.evaluation.agentReports.technical.score}/100
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 leading-relaxed">
                      {latestEvaluatedTurn.evaluation.agentReports.technical.verdict}
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600">
                      {latestEvaluatedTurn.evaluation.agentReports.technical.observations.map(
                        (obs, idx) => (
                          <li key={idx}>• {obs}</li>
                        )
                      )}
                    </ul>
                    <p className="text-xs text-slate-500">
                      Probe suggested:{' '}
                      <span className="text-slate-700">
                        {latestEvaluatedTurn.evaluation.agentReports.technical.nextProbeSuggestion}
                      </span>
                    </p>
                  </div>

                  {/* Agent 5: Communication Analyzer (Conditional — Voice Mode Only) */}
                  <div className="space-y-2.5">
                    {latestEvaluatedTurn.evaluation.agentReports.communication ? (
                      <>
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-xs font-semibold text-emerald-700">
                            {latestEvaluatedTurn.evaluation.agentReports.communication.agentName}
                          </h3>
                          <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                            {latestEvaluatedTurn.evaluation.agentReports.communication.score}/100
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 leading-relaxed">
                          {latestEvaluatedTurn.evaluation.agentReports.communication.verdict}
                        </p>
                        <ul className="space-y-1 text-xs text-slate-600">
                          {latestEvaluatedTurn.evaluation.agentReports.communication.observations.map(
                            (obs, idx) => (
                              <li key={idx}>• {obs}</li>
                            )
                          )}
                        </ul>
                        <p className="text-xs text-slate-500">
                          Coaching angle:{' '}
                          <span className="text-slate-700">
                            {
                              latestEvaluatedTurn.evaluation.agentReports.communication
                                .nextProbeSuggestion
                            }
                          </span>
                        </p>
                      </>
                    ) : (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-600">
                          Agent 5 · Communication Analyzer (Standby)
                        </h3>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          This turn was submitted via typed text. Use Speak Answer on your next
                          turn to activate real-time WPM, filler word, and pause cadence analysis.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Correct Concepts vs Incorrect/Missing Concepts */}
              {((latestEvaluatedTurn.evaluation.correctConcepts &&
                latestEvaluatedTurn.evaluation.correctConcepts.length > 0) ||
                (latestEvaluatedTurn.evaluation.incorrectExplanations &&
                  latestEvaluatedTurn.evaluation.incorrectExplanations.length > 0) ||
                latestEvaluatedTurn.evaluation.missedKeyPoints.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 text-xs">
                  {latestEvaluatedTurn.evaluation.correctConcepts &&
                    latestEvaluatedTurn.evaluation.correctConcepts.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-emerald-700 mb-1.5">Correct Concepts</h3>
                        <ul className="space-y-1 text-slate-700 leading-relaxed">
                          {latestEvaluatedTurn.evaluation.correctConcepts.map((c, idx) => (
                            <li key={idx}>• {c}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  <div>
                    <h3 className="font-semibold text-amber-700 mb-1.5">
                      Missing / Incorrect Explanations
                    </h3>
                    <ul className="space-y-1 text-slate-700 leading-relaxed">
                      {(latestEvaluatedTurn.evaluation.incorrectExplanations || []).map(
                        (item, idx) => (
                          <li key={`inc-${idx}`} className="text-rose-700">
                            • {item}
                          </li>
                        )
                      )}
                      {latestEvaluatedTurn.evaluation.missedKeyPoints.map((item, idx) => (
                        <li key={`miss-${idx}`}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {/* Expandable Ideal Answer & Improvement Guide */}
              {latestEvaluatedTurn.evaluation.idealAnswer && (
                <div className="pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowIdealAnswer((prev) => !prev)}
                    className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] inline-flex items-center gap-1.5"
                  >
                    <span>
                      {showIdealAnswer
                        ? 'Hide Ideal Answer & Improvement Guide'
                        : 'View Ideal Answer & Improvement Guide'}
                    </span>
                    {showIdealAnswer ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {showIdealAnswer && (
                    <div className="mt-2.5 p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                      <div className="font-semibold text-slate-900">Ideal Answer (Agent 4)</div>
                      <p className="text-slate-700 leading-relaxed">
                        {latestEvaluatedTurn.evaluation.idealAnswer}
                      </p>
                      {latestEvaluatedTurn.evaluation.improvementExplanation && (
                        <p className="text-slate-600 pt-1">
                          How to improve: {latestEvaluatedTurn.evaluation.improvementExplanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {answeredTurns.length > 1 && (
                <div className="pt-3 border-t border-slate-200 flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-slate-500">Inspect Turn:</span>
                  {answeredTurns.map((t) => (
                    <button
                      key={t.index}
                      type="button"
                      onClick={() => {
                        setReviewTurnIndex(t.index);
                        setShowIdealAnswer(false);
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-mono tabular-nums border transition-colors ${
                        latestEvaluatedTurn.index === t.index
                          ? 'bg-teal-50 border-teal-600/40 text-teal-800 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      T{t.index + 1} ({t.evaluation?.scoreOutOf10 ?? Math.round(((t.evaluation?.overallScore ?? 0) / 10) * 10) / 10}/10)
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Speech Telemetry & Conversation Log */}
        <div className="lg:col-span-4 space-y-6">
          {/* Speech Delivery Metrics */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Speech Delivery Metrics</h3>
              {isRecording && (
                <span className="inline-flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  <span>Listening</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs text-slate-500">Turn Elapsed</div>
                <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Speaking Pace</div>
                <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {liveMetrics.wpm > 0 ? `${liveMetrics.wpm} WPM` : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Word Count</div>
                <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {liveMetrics.wordCount}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Fillers / Long Pauses</div>
                <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {liveMetrics.fillerCount} / {liveMetrics.longPauseCount ?? 0}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Microphone Input Level</span>
                <span className="font-mono tabular-nums">{audioLevel}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[#0F766E] transition-all duration-100"
                  style={{ width: `${audioLevel}%` }}
                />
              </div>
            </div>

            {liveMetrics.fillerWords.length > 0 && (
              <p className="text-xs text-amber-700">
                Detected fillers: {liveMetrics.fillerWords.join(', ')}
              </p>
            )}
          </div>

          {/* Conversation History Log */}
          {answeredTurns.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">Conversation History</span>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {answeredTurns.length}
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200">
                {[...answeredTurns].reverse().map((turn) => (
                  <button
                    key={turn.index}
                    type="button"
                    onClick={() => setReviewTurnIndex(turn.index)}
                    className={`w-full text-left px-4 py-3 space-y-1 transition-colors ${
                      latestEvaluatedTurn?.index === turn.index
                        ? 'bg-teal-50/70'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900 truncate">
                        T{turn.index + 1} · {turn.topic}
                      </span>
                      <span className="font-mono tabular-nums text-[#0F766E] font-medium shrink-0">
                        {turn.evaluation?.overallScore ?? 0}/100
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 line-clamp-2">{turn.question}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
