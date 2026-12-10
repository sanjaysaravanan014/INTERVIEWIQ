export type InterviewTrack = 'Technical' | 'System Design' | 'HR & Behavioral' | 'Full-Loop';

export type DifficultyLevel = 'Junior' | 'Mid-Level' | 'Senior' | 'Staff';

export type VoiceName = 'Kore' | 'Charon' | 'Puck' | 'Fenrir' | 'Zephyr';

export type VoiceAccent = 'indian-female' | 'indian-male' | 'global';

export type AgentId =
  | 'resume_analyzer'
  | 'question_generator'
  | 'ai_interviewer'
  | 'answer_evaluator'
  | 'communication_analyzer'
  | 'video_analyzer'
  | 'feedback_generator';

export type AgentStatus = 'idle' | 'processing' | 'completed' | 'failed';

export type AIProviderMode = 'grok' | 'gemini';

export interface User {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  isGuest?: boolean;
  createdAt: string;
}

export interface ResumeProject {
  name: string;
  highlights: string;
  technologies?: string[];
}

export interface ResumeEducation {
  institution: string;
  degree: string;
  year?: string;
}

export interface ResumeExperience {
  company: string;
  role: string;
  duration: string;
  highlights: string[];
}

export interface ResumeProfile {
  id: string;
  userId: string;
  fileName: string;
  targetRole: string;
  candidateName: string;
  summary: string;
  yearsExperience: number;
  seniorityLevel: DifficultyLevel;
  skills: string[];
  technicalSkills?: string[];
  softSkills?: string[];
  education?: ResumeEducation[];
  experience?: ResumeExperience[];
  certifications?: string[];
  missingSkills?: string[];
  projects: ResumeProject[];
  strengths: string[];
  gaps: string[];
  recommendedFocus: string[];
  analyzedAt: string;
  providerUsed?: string;
  modelUsed?: string;
}

export interface GeneratedQuestion {
  id: string;
  category: 'Technical' | 'HR' | 'Project-Based' | 'Scenario-Based';
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
  question: string;
  rationale: string;
  expectedSignals: string[];
}

export interface SpeechMetrics {
  durationSeconds: number;
  wordCount: number;
  wpm: number;
  fillerCount: number;
  fillerWords: string[];
  longPauseCount?: number;
  longestPauseSeconds?: number;
  mode: 'voice' | 'text';
}

export interface VideoPresentationTelemetry {
  faceVisibleRatio?: number;
  frameCount?: number;
  brightnessLevel?: 'low' | 'balanced' | 'bright';
  cameraResolution?: string;
}

export interface VideoAnalysis {
  postureScore: number;
  eyeContactScore: number;
  composureScore: number;
  faceVisibility?: 'Clearly Visible' | 'Partially Visible' | 'Not Visible';
  gazeDirection?: 'Camera-Aligned' | 'Slightly Off-Axis' | 'Frequently Looking Away';
  headMovement?: 'Steady' | 'Moderate' | 'Frequent Movement';
  framingQuality?: string;
  summary: string;
  tips: string[];
}

export interface SpecialistAgentReport {
  agentId?: AgentId;
  agentName: string;
  focusArea: string;
  score: number;
  verdict: string;
  observations: string[];
  nextProbeSuggestion: string;
  providerUsed?: string;
}

export interface AnswerEvaluation {
  overallScore: number;
  scoreOutOf10?: number;
  technicalAccuracy: number;
  relevanceScore?: number;
  completenessScore?: number;
  depthAndClarity: number;
  problemSolving: number;
  communication: number;
  correctConcepts?: string[];
  incorrectExplanations?: string[];
  idealAnswer?: string;
  improvementExplanation?: string;
  strengths: string[];
  improvements: string[];
  missedKeyPoints: string[];
  conciseFeedback: string;
  nextDifficultyAdjustment: 'escalate' | 'maintain' | 'probe_deeper';
  videoAnalysis?: VideoAnalysis;
  communicationNotes?: string;
  agentReports?: {
    technical: SpecialistAgentReport;
    communication?: SpecialistAgentReport;
    video?: SpecialistAgentReport;
  };
}

export interface InterviewTurn {
  index: number;
  agentPersona: string;
  voiceName?: VoiceName;
  voiceStyle?: string;
  topic: string;
  difficulty: string;
  category?: 'Technical' | 'HR' | 'Project-Based' | 'Scenario-Based';
  spokenIntro?: string;
  question: string;
  adaptationReason?: string;
  expectedSignals: string[];
  answer?: string;
  speechMetrics?: SpeechMetrics;
  evaluation?: AnswerEvaluation;
  answeredAt?: string;
}

export interface StudyRoadmapItem {
  day: string;
  focus: string;
  action: string;
}

export interface LearningResource {
  topic: string;
  resourceType: string;
  recommendation: string;
}

export interface QuestionMarkSummary {
  turnIndex: number;
  topic: string;
  question: string;
  scoreOutOf10: number;
  overallScore: number;
  relevanceScore: number;
  correctConcepts: string[];
  incorrectConcepts: string[];
  idealAnswer: string;
}

export interface HistoricalComparison {
  previousSessionCount: number;
  previousAverageScore: number | null;
  scoreDelta: number | null;
  trendSummary: string;
}

export interface FinalReport {
  overallScore: number;
  technicalKnowledgeScore?: number;
  communicationScore?: number;
  answerRelevanceScore?: number;
  readinessVerdict: 'Strong Hire' | 'Hire' | 'Lean Hire' | 'Needs Preparation';
  executiveSummary: string;
  competencyScores: {
    technical: number;
    problemSolving: number;
    communication: number;
    presentation: number;
    roleFit: number;
  };
  questionWiseMarks?: QuestionMarkSummary[];
  topStrengths: string[];
  weaknesses?: string[];
  priorityGaps: string[];
  recommendedTopics?: string[];
  learningResources?: LearningResource[];
  studyRoadmap: StudyRoadmapItem[];
  historicalComparison?: HistoricalComparison;
  generatedAt: string;
  providerUsed?: string;
  modelUsed?: string;
}

export interface InterviewSession {
  id: string;
  userId: string;
  title: string;
  targetRole: string;
  track: InterviewTrack;
  difficulty: DifficultyLevel;
  resumeId?: string;
  totalQuestions?: number;
  isOpenEnded?: boolean;
  durationMinutes?: number;
  voiceAccent?: VoiceAccent;
  status: 'in_progress' | 'completed';
  generatedQuestionBank?: GeneratedQuestion[];
  turns: InterviewTurn[];
  finalReport?: FinalReport;
  createdAt: string;
  updatedAt: string;
}

export interface AnalyticsOverview {
  totalSessions: number;
  completedSessions: number;
  totalQuestionsAnswered: number;
  averageScore: number;
  averageWpm: number;
  averageFillerRate: number;
  scoreTrend: {
    label: string;
    date: string;
    overall: number;
    technical: number;
    communication: number;
  }[];
  competencyAverages: {
    subject: string;
    score: number;
    fullMark: number;
  }[];
  trackBreakdown: {
    track: string;
    sessions: number;
    avgScore: number;
  }[];
}

export interface AgentExecutionRecord {
  id: string;
  agentId: AgentId;
  userId: string;
  sessionId?: string;
  status: 'completed' | 'failed';
  provider: 'gemini-free';
  model: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  inputSummary: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  resultPreview: string;
  errorMessage?: string;
}

export interface AgentMetadata {
  id: AgentId;
  order: number;
  name: string;
  shortRole: string;
  responsibility: string;
  responsibilities: string[];
  systemInstructions: string;
  inputSpec: string;
  outputSpec: string;
  executionMode: 'async_queue' | 'sequential' | 'parallel_conditional';
}

export interface AgentCardSummary extends AgentMetadata {
  status: AgentStatus;
  lastExecutionTime: string | null;
  completedTasks: number;
  failedTasks: number;
  latestResult: string | null;
  latestError: string | null;
  totalTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
}

export interface AgentDetailViewData {
  agent: AgentCardSummary;
  history: AgentExecutionRecord[];
  errorLogs: AgentExecutionRecord[];
  usage: {
    totalCalls: number;
    completedCalls: number;
    failedCalls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    avgLatencyMs: number;
  };
}

export interface ProviderConfigurationStatus {
  configured: boolean;
  providerName: string;
  pricingTier: 'Free Tier ($0.00)';
  primaryModel: string;
  fastModel: string;
  ttsModel: string;
  availableFreeModels: {
    id: string;
    label: string;
    role: string;
    cost: string;
  }[];
  setupInstructions: string[];
}

export interface BackgroundJob {
  taskId: string;
  userId: string;
  type: 'resume_analysis' | 'final_report' | 'batch_evaluation' | 'question_generation';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  stage: string;
  result?: Record<string, unknown>;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

