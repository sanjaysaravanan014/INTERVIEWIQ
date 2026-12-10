import type { SpeechMetrics } from '../../src/types.ts';

const FILLER_PATTERNS = [
  /\bum+\b/gi,
  /\buh+\b/gi,
  /\blike\b/gi,
  /\bbasically\b/gi,
  /\bactually\b/gi,
  /\bliterally\b/gi,
  /\byou know\b/gi,
  /\bsort of\b/gi,
  /\bkind of\b/gi,
  /\bi mean\b/gi,
];

export interface DeterministicSpeechReport {
  mode: 'voice' | 'text';
  wordCount: number;
  sentenceCount: number;
  avgWordsPerSentence: number;
  durationSeconds: number;
  wpm: number;
  pacingBand: 'Too Slow' | 'Optimal' | 'Fast' | 'Not Measured (Text Only)';
  fillerCount: number;
  fillerRatePer100Words: number;
  detectedFillers: string[];
  longPauseCount: number;
  longestPauseSeconds: number;
  lexicalDiversity: number;
  measurementScopeNotice: string;
}

export function analyzeSpeechDeterministic(
  transcript: string,
  metrics?: SpeechMetrics
): DeterministicSpeechReport {
  const cleaned = transcript.trim();
  const words = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const avgWordsPerSentence = Number((wordCount / sentenceCount).toFixed(1));

  const detectedSet = new Set<string>();
  let fillerCount = 0;
  for (const pattern of FILLER_PATTERNS) {
    const matches = cleaned.match(pattern);
    if (matches) {
      fillerCount += matches.length;
      matches.forEach((m) => detectedSet.add(m.toLowerCase()));
    }
  }

  const normalizedWords = words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
  const uniqueWords = new Set(normalizedWords);
  const lexicalDiversity =
    normalizedWords.length > 0
      ? Number((uniqueWords.size / normalizedWords.length).toFixed(2))
      : 0;

  const isVoice = metrics?.mode === 'voice';
  const durationSeconds = Math.max(0, Math.round(metrics?.durationSeconds ?? 0));
  const wpm =
    isVoice && durationSeconds >= 3
      ? Math.round((wordCount / durationSeconds) * 60)
      : isVoice
        ? Math.max(0, Math.round(metrics?.wpm ?? 0))
        : 0;

  let pacingBand: DeterministicSpeechReport['pacingBand'] = 'Not Measured (Text Only)';
  if (isVoice && wpm > 0) {
    if (wpm < 110) pacingBand = 'Too Slow';
    else if (wpm <= 165) pacingBand = 'Optimal';
    else pacingBand = 'Fast';
  }

  const longPauseCount = isVoice ? Math.max(0, Math.round(metrics?.longPauseCount ?? 0)) : 0;
  const longestPauseSeconds = isVoice
    ? Number((metrics?.longestPauseSeconds ?? 0).toFixed(1))
    : 0;

  const fillerRatePer100Words =
    wordCount > 0 ? Number(((fillerCount / wordCount) * 100).toFixed(1)) : 0;

  const measurementScopeNotice = isVoice
    ? 'Computed from live speech transcript, elapsed capture timing, pause intervals, and filler patterns. Vocal pitch/pronunciation acoustics are not inferred from text.'
    : 'Text-only response: speaking speed, pauses, vocal tone, and pronunciation cannot be measured from typed input.';

  return {
    mode: isVoice ? 'voice' : 'text',
    wordCount,
    sentenceCount,
    avgWordsPerSentence,
    durationSeconds,
    wpm,
    pacingBand,
    fillerCount,
    fillerRatePer100Words,
    detectedFillers: Array.from(detectedSet),
    longPauseCount,
    longestPauseSeconds,
    lexicalDiversity,
    measurementScopeNotice,
  };
}
