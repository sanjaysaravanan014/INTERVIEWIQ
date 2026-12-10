import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Clock,
  Cpu,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Plus,
  X,
} from 'lucide-react';
import { api, getRealtimeWsUrl, setAuthToken } from './lib/api.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ResumeLabView } from './components/ResumeLabView.tsx';
import { LiveInterviewView } from './components/LiveInterviewView.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { MultiAgentSystemView } from './components/MultiAgentSystemView.tsx';
import type {
  AgentCardSummary,
  AnalyticsOverview,
  BackgroundJob,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  ProviderConfigurationStatus,
  ResumeProfile,
  User,
  VoiceAccent,
} from './types.ts';

type NavTab = 'overview' | 'agents' | 'resumes' | 'interview' | 'analytics' | 'history';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] =
  [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'agents', label: 'Multi-Agent AI', icon: Cpu },
    { id: 'resumes', label: 'Resume Lab', icon: FileText },
    { id: 'interview', label: 'Live Interview', icon: Mic },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'history', label: 'Session History', icon: Clock },
  ];

const TAB_TITLES: Record<NavTab, string> = {
  overview: 'Overview',
  agents: 'Multi-Agent AI System',
  resumes: 'Resume Lab',
  interview: 'Live Interview',
  analytics: 'Performance Analytics',
  history: 'Session History',
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [resumes, setResumes] = useState<ResumeProfile[]>([]);
  const [interviews, setInterviews] = useState<InterviewSession[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [activeSession, setActiveSession] = useState<InterviewSession | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  // Multi-Agent System & Async Queue live state
  const [agents, setAgents] = useState<AgentCardSummary[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderConfigurationStatus | null>(null);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const refreshAgents = useCallback(async () => {
    try {
      const data = await api.getAgentsStatus();
      setAgents(data.agents);
      setProviderStatus(data.provider);
      setJobs(data.jobs);
    } catch (err) {
      console.error('Failed to refresh agent status:', err);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    try {
      const [resumeRes, interviewRes, analyticsRes, agentRes] = await Promise.all([
        api.getResumes(),
        api.getInterviews(),
        api.getAnalytics(),
        api.getAgentsStatus(),
      ]);
      setResumes(resumeRes.resumes);
      setInterviews(interviewRes.interviews);
      setAnalytics(analyticsRes.analytics);
      setAgents(agentRes.agents);
      setProviderStatus(agentRes.provider);
      setJobs(agentRes.jobs);
    } catch (err) {
      console.error('Failed to sync workspace data:', err);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  // Authenticated WebSocket listener for live agent statuses & background job updates
  useEffect(() => {
    if (!user) return;
    let closedByUser = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      const wsUrl = getRealtimeWsUrl();
      if (!wsUrl) return;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUser) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
        };
        ws.onerror = () => {
          ws.close();
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'ws:connected') {
              if (Array.isArray(msg.agents)) setAgents(msg.agents);
              if (Array.isArray(msg.jobs)) setJobs(msg.jobs);
            } else if (msg.type === 'agent:status') {
              setAgents((prev) =>
                prev.map((a) =>
                  a.id === msg.agentId
                    ? {
                        ...a,
                        status: msg.status,
                        lastExecutionTime: msg.timestamp || a.lastExecutionTime,
                        latestResult:
                          msg.status === 'completed' && msg.detail ? msg.detail : a.latestResult,
                        latestError:
                          msg.status === 'failed' && msg.detail ? msg.detail : null,
                      }
                    : a
                )
              );
              if (msg.status === 'completed' || msg.status === 'failed') {
                api
                  .getAgentsStatus()
                  .then((r) => {
                    setAgents(r.agents);
                    setProviderStatus(r.provider);
                  })
                  .catch(() => {});
              }
            } else if (msg.type === 'job:update' && msg.job) {
              const incoming = msg.job as BackgroundJob;
              setJobs((prev) => {
                const exists = prev.some((j) => j.taskId === incoming.taskId);
                if (!exists) return [incoming, ...prev].slice(0, 30);
                return prev.map((j) => (j.taskId === incoming.taskId ? incoming : j));
              });
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
    };
  }, [user]);

  async function handleStartInterview(config: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeId?: string;
    durationMinutes?: number;
    voiceAccent?: VoiceAccent;
  }) {
    const { interview } = await api.startInterview(config);
    setInterviews((prev) => [interview, ...prev]);
    setActiveSession(interview);
    setActiveTab('interview');
    setMobileMenuOpen(false);
    api.getAnalytics().then((r) => setAnalytics(r.analytics)).catch(() => {});
    refreshAgents();
  }

  function handleSessionUpdated(updated: InterviewSession) {
    setActiveSession(updated);
    setInterviews((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((s) => (s.id === updated.id ? updated : s));
    });
    api.getAnalytics().then((r) => setAnalytics(r.analytics)).catch(() => {});
    refreshAgents();
  }

  function handleOpenInterview(session: InterviewSession) {
    setActiveSession(session);
    setActiveTab('interview');
    setMobileMenuOpen(false);
  }

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setResumes([]);
    setInterviews([]);
    setAnalytics(null);
    setActiveSession(null);
    setAgents([]);
    setJobs([]);
    setActiveTab('overview');
  }

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const activeProcessingAgents = agents.filter((a) => a.status === 'processing').length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center shrink-0">
            IQ
          </span>
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            InterviewIQ
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800 border border-teal-200/80'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {id === 'agents' && activeProcessingAgents > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[11px] font-mono font-medium tabular-nums">
                    {activeProcessingAgents}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">{user.name}</div>
            <div className="text-xs text-slate-500 truncate">{user.roleTitle}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Nav */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  IQ
                </span>
                <span className="text-base font-bold tracking-tight text-slate-900">InterviewIQ</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-teal-50 text-teal-800 border border-teal-200/80'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    {id === 'agents' && activeProcessingAgents > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[11px] font-mono font-medium tabular-nums">
                        {activeProcessingAgents}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 bg-white sticky top-0 z-30 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span className="text-slate-500">InterviewIQ</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="text-slate-900 font-medium">{TAB_TITLES[activeTab]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveSession(null);
              setActiveTab('interview');
            }}
            className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Interview</span>
          </button>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-8">
          {loadingWorkspace && interviews.length === 0 && resumes.length === 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  user={user}
                  resumes={resumes}
                  interviews={interviews}
                  analytics={analytics}
                  onStartInterview={handleStartInterview}
                  onOpenInterview={handleOpenInterview}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'agents' && (
                <MultiAgentSystemView
                  agents={agents}
                  provider={providerStatus}
                  jobs={jobs}
                  wsConnected={wsConnected}
                  onRefresh={refreshAgents}
                  onProviderUpdated={setProviderStatus}
                />
              )}

              {activeTab === 'resumes' && (
                <ResumeLabView
                  resumes={resumes}
                  defaultRole={user.roleTitle}
                  onResumeAdded={(r) => {
                    setResumes((prev) => [r, ...prev]);
                    refreshAgents();
                  }}
                  onResumeDeleted={(id) =>
                    setResumes((prev) => prev.filter((item) => item.id !== id))
                  }
                  onLaunchFromResume={handleStartInterview}
                />
              )}

              {activeTab === 'interview' && (
                <LiveInterviewView
                  session={activeSession}
                  resumes={resumes}
                  defaultRole={user.roleTitle}
                  onSessionUpdated={handleSessionUpdated}
                  onStartNew={handleStartInterview}
                  onResetSession={() => setActiveSession(null)}
                />
              )}

              {activeTab === 'analytics' && (
                <AnalyticsView
                  analytics={analytics}
                  onStartInterview={() => {
                    setActiveSession(null);
                    setActiveTab('interview');
                  }}
                />
              )}

              {activeTab === 'history' && (
                <HistoryView
                  interviews={interviews}
                  onOpenInterview={handleOpenInterview}
                  onInterviewDeleted={(id) => {
                    setInterviews((prev) => prev.filter((item) => item.id !== id));
                    if (activeSession?.id === id) setActiveSession(null);
                    api.getAnalytics().then((r) => setAnalytics(r.analytics)).catch(() => {});
                  }}
                  onStartNew={() => {
                    setActiveSession(null);
                    setActiveTab('interview');
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
