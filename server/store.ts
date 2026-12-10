import fs from 'fs';
import path from 'path';
import type {
  AgentExecutionRecord,
  AgentId,
  BackgroundJob,
  InterviewSession,
  ResumeProfile,
  User,
} from '../src/types.ts';

export interface StoredUser extends User {
  passwordHash: string;
}

interface StoreData {
  users: StoredUser[];
  resumes: ResumeProfile[];
  interviews: InterviewSession[];
  agentExecutions: AgentExecutionRecord[];
  jobs: BackgroundJob[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'interviewiq-store.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

function defaultStore(): StoreData {
  return {
    users: [],
    resumes: [],
    interviews: [],
    agentExecutions: [],
    jobs: [],
  };
}

function loadStore(): StoreData {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return defaultStore();
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      resumes: Array.isArray(parsed.resumes) ? parsed.resumes : [],
      interviews: Array.isArray(parsed.interviews) ? parsed.interviews : [],
      agentExecutions: Array.isArray(parsed.agentExecutions) ? parsed.agentExecutions : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
    };
  } catch {
    return defaultStore();
  }
}

let state: StoreData = loadStore();

function persist(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = path.resolve(DATA_DIR, `interviewiq-store.${process.pid}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

export function sanitizeUser(user: StoredUser): User {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    roleTitle: user.roleTitle,
    isGuest: user.isGuest,
    createdAt: user.createdAt,
  };
}

export const store = {
  findUserByEmail(email: string): StoredUser | undefined {
    const normalized = email.trim().toLowerCase();
    return state.users.find((u) => u.email.toLowerCase() === normalized);
  },

  findUserById(id: string): StoredUser | undefined {
    return state.users.find((u) => u.id === id);
  },

  createUser(user: StoredUser): User {
    state.users.push(user);
    persist();
    return sanitizeUser(user);
  },

  listResumesByUser(userId: string): ResumeProfile[] {
    return state.resumes
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
  },

  findResumeById(id: string): ResumeProfile | undefined {
    return state.resumes.find((r) => r.id === id);
  },

  saveResume(profile: ResumeProfile): ResumeProfile {
    state.resumes.push(profile);
    persist();
    return profile;
  },

  deleteResume(id: string, userId: string): boolean {
    const before = state.resumes.length;
    state.resumes = state.resumes.filter((r) => !(r.id === id && r.userId === userId));
    if (state.resumes.length !== before) {
      persist();
      return true;
    }
    return false;
  },

  listInterviewsByUser(userId: string): InterviewSession[] {
    return state.interviews
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  findInterviewById(id: string): InterviewSession | undefined {
    return state.interviews.find((s) => s.id === id);
  },

  saveInterview(session: InterviewSession): InterviewSession {
    const idx = state.interviews.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      state.interviews[idx] = session;
    } else {
      state.interviews.push(session);
    }
    persist();
    return session;
  },

  deleteInterview(id: string, userId: string): boolean {
    const before = state.interviews.length;
    state.interviews = state.interviews.filter((s) => !(s.id === id && s.userId === userId));
    if (state.interviews.length !== before) {
      persist();
      return true;
    }
    return false;
  },

  // --- Agent Execution History ---
  recordAgentExecution(record: AgentExecutionRecord): AgentExecutionRecord {
    state.agentExecutions.unshift(record);
    if (state.agentExecutions.length > 600) {
      state.agentExecutions = state.agentExecutions.slice(0, 600);
    }
    persist();
    return record;
  },

  listAgentExecutionsByUser(userId: string, agentId?: AgentId): AgentExecutionRecord[] {
    return state.agentExecutions.filter(
      (r) => r.userId === userId && (!agentId || r.agentId === agentId)
    );
  },

  // --- Background Jobs ---
  saveJob(job: BackgroundJob): BackgroundJob {
    const idx = state.jobs.findIndex((j) => j.taskId === job.taskId);
    if (idx >= 0) {
      state.jobs[idx] = job;
    } else {
      state.jobs.unshift(job);
      if (state.jobs.length > 200) {
        state.jobs = state.jobs.slice(0, 200);
      }
    }
    persist();
    return job;
  },

  findJobById(taskId: string): BackgroundJob | undefined {
    return state.jobs.find((j) => j.taskId === taskId);
  },

  listJobsByUser(userId: string): BackgroundJob[] {
    return state.jobs
      .filter((j) => j.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
  },
};
