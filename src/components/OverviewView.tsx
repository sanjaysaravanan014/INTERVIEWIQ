import React, { useEffect, useState } from 'react';
import { ArrowRight, FileText, Loader2, Play } from 'lucide-react';
import type {
  AnalyticsOverview,
  DifficultyLevel,
  InterviewSession,
  InterviewTrack,
  ResumeProfile,
  User,
  VoiceAccent,
} from '../types.ts';

interface OverviewViewProps {
  user: User;
  resumes: ResumeProfile[];
  interviews: InterviewSession[];
  analytics: AnalyticsOverview | null;
  onStartInterview: (config: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeId?: string;
    durationMinutes?: number;
    voiceAccent?: VoiceAccent;
  }) => Promise<void>;
  onOpenInterview: (session: InterviewSession) => void;
  onNavigate: (tab: 'resumes' | 'interview' | 'analytics' | 'history') => void;
}

const TRACKS: InterviewTrack[] = ['Full-Loop', 'Technical', 'System Design', 'HR & Behavioral'];
const LEVELS: DifficultyLevel[] = ['Junior', 'Mid-Level', 'Senior', 'Staff'];
const DURATION_PRESETS = [10, 15, 20, 30, 45];
const VOICE_OPTIONS: { value: VoiceAccent; label: string }[] = [
  { value: 'indian-female', label: 'Indian English · Female (Ananya)' },
  { value: 'indian-male', label: 'Indian English · Male (Arjun)' },
  { value: 'global', label: 'Global English (Neutral)' },
];

export function OverviewView({
  user,
  resumes,
  interviews,
  analytics,
  onStartInterview,
  onOpenInterview,
  onNavigate,
}: OverviewViewProps) {
  const [targetRole, setTargetRole] = useState(user.roleTitle || 'Senior Full-Stack Engineer');
  const [track, setTrack] = useState<InterviewTrack>('Full-Loop');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Senior');
  const [durationMinutes, setDurationMinutes] = useState<number>(20);
  const [voiceAccent, setVoiceAccent] = useState<VoiceAccent>('indian-female');
  const [resumeId, setResumeId] = useState<string>(resumes[0]?.id || '');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!resumeId && resumes.length > 0) {
      setResumeId(resumes[0].id);
    }
  }, [resumes, resumeId]);

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStarting(true);
    const clampedMinutes = Math.min(120, Math.max(5, Math.round(Number(durationMinutes) || 20)));
    try {
      await onStartInterview({
        targetRole,
        track,
        difficulty,
        resumeId: resumeId || undefined,
        durationMinutes: clampedMinutes,
        voiceAccent,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch interview.');
    } finally {
      setStarting(false);
    }
  }

  const recentSessions = interviews.slice(0, 5);

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure an adaptive interview round or review performance across your recent sessions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('resumes')}
          className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 shadow-xs transition-colors inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>{resumes.length > 0 ? `Manage Resumes (${resumes.length})` : 'Upload PDF Resume'}</span>
        </button>
      </div>

      {/* 4-Column Tabular KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Average Readiness</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics && analytics.totalQuestionsAnswered > 0 ? `${analytics.averageScore}/100` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Across evaluated turns</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Sessions Completed</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics ? analytics.completedSessions : 0}
            <span className="text-sm font-normal text-slate-500 ml-1.5">
              / {analytics ? analytics.totalSessions : 0}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Full hiring debriefs</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Questions Answered</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics ? analytics.totalQuestionsAnswered : 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">Scored by Evaluator Agent</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Voice Delivery Pace</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics && analytics.averageWpm > 0 ? `${analytics.averageWpm} WPM` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Target range 125–155 WPM</div>
        </div>
      </div>

      {/* Main 2-column split: Quick Launcher + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Quick Launcher */}
        <form
          onSubmit={handleLaunch}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Start Adaptive Session</h2>
            <p className="mt-1 text-xs text-slate-600">
              Tailors questions to your role, seniority, and optional analyzed resume.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="qs-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                Target Role
              </label>
              <input
                id="qs-role"
                type="text"
                required
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Staff Backend Engineer"
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Interview Track
              </span>
              <div className="grid grid-cols-2 gap-2">
                {TRACKS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTrack(t)}
                    className={`h-9 px-3 rounded-lg text-xs border transition-colors whitespace-nowrap ${
                      track === t
                        ? 'bg-teal-50 border-teal-600/40 text-teal-800 font-medium'
                        : 'bg-white border-slate-200 text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qs-level" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Seniority Level
                </label>
                <select
                  id="qs-level"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15"
                >
                  {LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="qs-voice" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Interviewer Voice
                </label>
                <select
                  id="qs-voice"
                  value={voiceAccent}
                  onChange={(e) => setVoiceAccent(e.target.value as VoiceAccent)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15"
                >
                  {VOICE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="qs-duration" className="text-xs font-medium text-slate-700">
                  Interview Duration (Minutes)
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">5–120 min</span>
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
                    id="qs-duration"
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
                      setDurationMinutes((prev) => Math.min(120, Math.max(5, Math.round(prev || 20))))
                    }
                    className="w-16 h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono tabular-nums text-slate-900 text-right focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15"
                  />
                  <span className="text-xs text-slate-500">min</span>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="qs-resume" className="block text-xs font-medium text-slate-700 mb-1.5">
                Resume Context
              </label>
              <select
                id="qs-resume"
                value={resumeId}
                onChange={(e) => setResumeId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15"
              >
                <option value="">No resume attached (Role-based only)</option>
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.candidateName} — {r.fileName} ({r.targetRole})
                  </option>
                ))}
              </select>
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
            className="w-full h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
          >
            {starting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Initializing Panel...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Begin Interview</span>
              </>
            )}
          </button>
        </form>

        {/* Recent Sessions Table */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Recent Interview Sessions</h2>
            {interviews.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors whitespace-nowrap shrink-0"
              >
                View All
              </button>
            )}
          </div>

          {recentSessions.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900">No interview sessions yet</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Start your first adaptive interview on the left, or upload your PDF resume in Resume
                Lab to generate tailored technical and behavioral probes.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="py-3 px-6 font-medium">Role &amp; Track</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Score</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {recentSessions.map((session) => {
                    const answered = session.turns.filter((t) => t.evaluation);
                    const avg =
                      session.finalReport?.overallScore ??
                      (answered.length > 0
                        ? Math.round(
                            answered.reduce(
                              (sum, t) => sum + (t.evaluation?.overallScore ?? 0),
                              0
                            ) / answered.length
                          )
                        : null);
                    const verdict = session.finalReport?.readinessVerdict;

                    return (
                      <tr
                        key={session.id}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="py-3.5 px-6">
                          <div className="font-medium text-slate-900">{session.targetRole}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {session.track} · {session.difficulty} ·{' '}
                            {new Date(session.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          {session.status === 'completed' ? (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                verdict === 'Strong Hire' || verdict === 'Hire'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : verdict === 'Lean Hire'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : verdict === 'Needs Preparation'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {verdict || 'Completed'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border bg-teal-50 text-teal-700 border-teal-200">
                              In Progress ({answered.length} {answered.length === 1 ? 'turn' : 'turns'})
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {avg !== null ? `${avg}` : '—'}
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenInterview(session)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors whitespace-nowrap"
                          >
                            <span>{session.status === 'completed' ? 'Debrief' : 'Resume'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
