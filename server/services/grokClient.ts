import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { ProviderConfigurationStatus } from '../../src/types.ts';

export const FREE_MODELS_CATALOG = [
  {
    id: 'gemini-3.5-flash',
    label: 'Gemini 3.5 Flash',
    role: 'Primary Reasoning, Interviewer, Resume & Evaluation Agents',
    cost: '$0.00 (Free Tier)',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    role: 'High-Throughput Parallel Communication & Video Analysis',
    cost: '$0.00 (Free Tier)',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Flash)',
    role: 'Primary Reasoning, Interviewer, Resume & Evaluation Agents',
    cost: '$0.00 (Free Tier)',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    role: 'High-Throughput Parallel Communication & Video Analysis',
    cost: '$0.00 (Free Tier)',
  },
];

export const FREE_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const ALLOWED_FREE_MODEL_IDS = FREE_MODELS_CATALOG.map((m) => m.id);

let configuredPrimaryModel =
  process.env.FREE_AI_MODEL && ALLOWED_FREE_MODEL_IDS.includes(process.env.FREE_AI_MODEL.trim())
    ? process.env.FREE_AI_MODEL.trim()
    : 'gemini-3.5-flash-lite';

let configuredFastModel =
  process.env.FREE_FAST_MODEL && ALLOWED_FREE_MODEL_IDS.includes(process.env.FREE_FAST_MODEL.trim())
    ? process.env.FREE_FAST_MODEL.trim()
    : 'gemini-3.5-flash-lite';

function getGeminiApiKey(): string | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

export function isFreeAiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function updateRuntimeConfig(params: {
  primaryModel?: string;
  fastModel?: string;
}): ProviderConfigurationStatus {
  if (params.primaryModel && ALLOWED_FREE_MODEL_IDS.includes(params.primaryModel)) {
    configuredPrimaryModel = params.primaryModel;
  }
  if (params.fastModel && ALLOWED_FREE_MODEL_IDS.includes(params.fastModel)) {
    configuredFastModel = params.fastModel;
  }
  return getProviderConfigurationStatus();
}

export function getProviderConfigurationStatus(): ProviderConfigurationStatus {
  const configured = isFreeAiConfigured();
  const setupInstructions = configured
    ? [
        `All 7 specialized agents are powered by Free-Tier Gemini models (${configuredPrimaryModel} + ${configuredFastModel}) at $0.00 API cost.`,
        `Human voice synthesis uses free-tier ${FREE_TTS_MODEL}. No paid API key or billing account is required.`,
      ]
    : [
        'Open Settings > Secrets and verify that GEMINI_API_KEY is attached (free-tier AI Studio key).',
        'No paid subscription or Grok billing key is required — all 7 agents run on free-tier Gemini models ($0.00).',
      ];

  return {
    configured,
    providerName: 'Gemini Free Tier (AI Studio)',
    pricingTier: 'Free Tier ($0.00)',
    primaryModel: configuredPrimaryModel,
    fastModel: configuredFastModel,
    ttsModel: FREE_TTS_MODEL,
    availableFreeModels: FREE_MODELS_CATALOG,
    setupInstructions,
  };
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your free-tier Gemini API key.'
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

export async function testFreeAiConnection(): Promise<{
  connected: boolean;
  providerName: string;
  pricingTier: string;
  configuredModel: string;
  fastModel: string;
  latencyMs: number;
  models: string[];
  error?: string;
}> {
  const started = Date.now();
  try {
    const ai = createGeminiClient();
    // Lightweight free-tier connectivity check
    const resp = await Promise.race([
      ai.models.generateContent({
        model: configuredFastModel,
        contents: 'Reply with OK.',
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MODEL_TIMEOUT')), 12000)
      ),
    ]);
    if (!resp.text) {
      throw new Error('Empty response from free-tier Gemini model.');
    }
    return {
      connected: true,
      providerName: 'Gemini Free Tier (AI Studio)',
      pricingTier: 'Free Tier ($0.00)',
      configuredModel: configuredPrimaryModel,
      fastModel: configuredFastModel,
      latencyMs: Date.now() - started,
      models: [...ALLOWED_FREE_MODEL_IDS, FREE_TTS_MODEL],
    };
  } catch (err) {
    return {
      connected: false,
      providerName: 'Gemini Free Tier (AI Studio)',
      pricingTier: 'Free Tier ($0.00)',
      configuredModel: configuredPrimaryModel,
      fastModel: configuredFastModel,
      latencyMs: Date.now() - started,
      models: ALLOWED_FREE_MODEL_IDS,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface AgentCompletionResult<T> {
  data: T;
  provider: 'gemini-free';
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

function cleanAndParseJson<T>(raw: string | null | undefined, label: string): T {
  if (!raw || !raw.trim()) {
    throw new Error(`${label} returned an empty response.`);
  }
  let cleaned = raw.trim();
  cleaned = cleaned
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace > 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned) as T;
}

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('overloaded') ||
    msg.includes('high demand') ||
    msg.includes('timeout') ||
    msg.includes('MODEL_TIMEOUT') ||
    msg.includes('ECONNRESET')
  );
}

export async function invokeStructuredAgent<T>(params: {
  agentLabel: string;
  systemPrompt: string;
  userPrompt: string;
  jsonSchemaDescription: string;
  images?: { mimeType: string; base64Data: string; dataUrl: string }[];
  pdfAttachment?: { mimeType: string; base64Data: string };
  preferFast?: boolean;
}): Promise<AgentCompletionResult<T>> {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.pdfAttachment) {
    parts.push({
      inlineData: {
        mimeType: params.pdfAttachment.mimeType,
        data: params.pdfAttachment.base64Data,
      },
    });
  }
  if (params.images && params.images.length > 0) {
    for (const img of params.images) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64Data,
        },
      });
    }
  }

  parts.push({
    text: `${params.systemPrompt}\n\nSTRICT OUTPUT CONTRACT:\nReturn ONLY a single valid JSON object (no markdown fences, no commentary outside JSON) matching:\n${params.jsonSchemaDescription}\n\nINPUT:\n${params.userPrompt}`,
  });

  const primary = configuredPrimaryModel;
  const fast = configuredFastModel;
  const useThinkingOn = (model: string) => model === 'gemini-4-hydrogen';

  const backupModel =
    fast !== 'gemini-3.5-flash' && primary !== 'gemini-3.5-flash' ? 'gemini-3.5-flash' : fast;

  const attempts = params.preferFast
    ? [
        { model: fast, delayMs: 0, useThinking: useThinkingOn(fast), timeoutMs: 14000 },
        { model: primary, delayMs: 350, useThinking: useThinkingOn(primary), timeoutMs: 15000 },
        { model: fast, delayMs: 900, useThinking: useThinkingOn(fast), timeoutMs: 18000 },
        { model: backupModel, delayMs: 1500, useThinking: false, timeoutMs: 25000 },
      ]
    : [
        { model: primary, delayMs: 0, useThinking: useThinkingOn(primary), timeoutMs: 15000 },
        { model: fast, delayMs: 300, useThinking: useThinkingOn(fast), timeoutMs: 16000 },
        { model: fast, delayMs: 900, useThinking: useThinkingOn(fast), timeoutMs: 18000 },
        { model: backupModel, delayMs: 1500, useThinking: false, timeoutMs: 25000 },
      ];

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const step = attempts[i];
    if (step.delayMs > 0) {
      await new Promise((r) => setTimeout(r, step.delayMs + Math.floor(Math.random() * 160)));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config: Record<string, unknown> = {
        responseMimeType: 'application/json',
      };
      if (step.useThinking) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      const response = await Promise.race([
        ai.models.generateContent({
          model: step.model,
          contents: { parts },
          config,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('MODEL_TIMEOUT')), step.timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);

      const parsed = cleanAndParseJson<T>(response.text, params.agentLabel);
      const usage = response.usageMetadata;
      const promptTokens = usage?.promptTokenCount ?? 0;
      const completionTokens = usage?.candidatesTokenCount ?? 0;
      const totalTokens = usage?.totalTokenCount ?? promptTokens + completionTokens;

      return {
        data: parsed,
        provider: 'gemini-free',
        model: step.model,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: 0, // 100% Free-Tier Gemini models ($0.00)
      };
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
      if (!isRetryableError(err) || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}
