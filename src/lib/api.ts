import type {
  AgentCardSummary,
  AgentDetailViewData,
  AgentId,
  AnalyticsOverview,
  AnswerEvaluation,
  BackgroundJob,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  ProviderConfigurationStatus,
  ResumeProfile,
  SpeechMetrics,
  User,
  VoiceAccent,
} from '../types.ts';

// Keep auth token strictly in memory (never in localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function getRealtimeWsUrl(): string | null {
  if (!authToken || typeof window === 'undefined') return null;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(authToken)}`;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }

  return data as T;
}

export const api = {
  async register(payload: {
    name: string;
    email: string;
    password: string;
    roleTitle?: string;
  }): Promise<{ token: string; user: User }> {
    return request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async login(payload: {
    email: string;
    password: string;
  }): Promise<{ token: string; user: User }> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async guestSignIn(roleTitle?: string): Promise<{ token: string; user: User }> {
    return request('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ roleTitle }),
    });
  },

  async getMe(): Promise<{ user: User }> {
    return request('/api/auth/me');
  },

  // --- Multi-Agent AI System & Background Jobs ---
  async getAgentsStatus(): Promise<{
    provider: ProviderConfigurationStatus;
    agents: AgentCardSummary[];
    jobs: BackgroundJob[];
  }> {
    return request('/api/agents/status');
  },

  async getAgentDetail(agentId: AgentId): Promise<AgentDetailViewData> {
    return request(`/api/agents/${encodeURIComponent(agentId)}`);
  },

  async updateAgentConfig(payload: {
    primaryModel?: string;
    fastModel?: string;
  }): Promise<{ provider: ProviderConfigurationStatus }> {
    return request('/api/agents/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async testAiConnection(): Promise<{
    connected: boolean;
    providerName: string;
    pricingTier: string;
    configuredModel: string;
    fastModel: string;
    latencyMs: number;
    models: string[];
    error?: string;
  }> {
    return request('/api/agents/test-connection', {
      method: 'POST',
    });
  },

  async getJobs(): Promise<{ jobs: BackgroundJob[] }> {
    return request('/api/jobs');
  },

  async getJob(taskId: string): Promise<{ job: BackgroundJob }> {
    return request(`/api/jobs/${encodeURIComponent(taskId)}`);
  },

  // --- Resumes ---
  async getResumes(): Promise<{ resumes: ResumeProfile[] }> {
    return request('/api/resumes');
  },

  async analyzeResume(params: {
    file?: File;
    resumeText?: string;
    targetRole: string;
  }): Promise<{ resume: ResumeProfile }> {
    const form = new FormData();
    form.append('targetRole', params.targetRole);
    if (params.file) {
      form.append('resumeFile', params.file);
    }
    if (params.resumeText) {
      form.append('resumeText', params.resumeText);
    }
    return request('/api/resumes/analyze', {
      method: 'POST',
      body: form,
    });
  },

  async analyzeResumeAsync(params: {
    file?: File;
    resumeText?: string;
    targetRole: string;
  }): Promise<{ job: BackgroundJob }> {
    const form = new FormData();
    form.append('targetRole', params.targetRole);
    if (params.file) {
      form.append('resumeFile', params.file);
    }
    if (params.resumeText) {
      form.append('resumeText', params.resumeText);
    }
    return request('/api/resumes/analyze-async', {
      method: 'POST',
      body: form,
    });
  },

  async deleteResume(id: string): Promise<{ ok: boolean }> {
    return request(`/api/resumes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // --- Interviews ---
  async getInterviews(): Promise<{ interviews: InterviewSession[] }> {
    return request('/api/interviews');
  },

  async getInterview(id: string): Promise<{ interview: InterviewSession }> {
    return request(`/api/interviews/${encodeURIComponent(id)}`);
  },

  async startInterview(payload: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeId?: string;
    durationMinutes?: number;
    voiceAccent?: VoiceAccent;
  }): Promise<{ interview: InterviewSession }> {
    return request('/api/interviews/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async synthesizeSpeech(payload: {
    text: string;
    voiceName?: string;
    style?: string;
    voiceAccent?: VoiceAccent;
  }): Promise<{ audioBase64: string; mimeType: string }> {
    return request('/api/tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async transcribeSpeech(payload: {
    audioBase64: string;
    mimeType: string;
  }): Promise<{ transcript: string }> {
    return request('/api/stt', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async submitAnswer(
    interviewId: string,
    payload: {
      answer: string;
      speechMetrics?: SpeechMetrics;
    }
  ): Promise<{
    interview: InterviewSession;
    latestEvaluation: AnswerEvaluation;
    readyToComplete: boolean;
  }> {
    return request(`/api/interviews/${encodeURIComponent(interviewId)}/answer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async completeInterview(interviewId: string): Promise<{ interview: InterviewSession }> {
    return request(`/api/interviews/${encodeURIComponent(interviewId)}/complete`, {
      method: 'POST',
    });
  },

  async completeInterviewAsync(interviewId: string): Promise<{ job: BackgroundJob }> {
    return request(`/api/interviews/${encodeURIComponent(interviewId)}/complete-async`, {
      method: 'POST',
    });
  },

  async deleteInterview(interviewId: string): Promise<{ ok: boolean }> {
    return request(`/api/interviews/${encodeURIComponent(interviewId)}`, {
      method: 'DELETE',
    });
  },

  async getAnalytics(): Promise<{ analytics: AnalyticsOverview }> {
    return request('/api/analytics');
  },
};
