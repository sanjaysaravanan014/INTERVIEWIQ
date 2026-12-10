import React, { useMemo, useState } from 'react';
import { ArrowRight, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { InterviewSession } from '../types.ts';

interface HistoryViewProps {
  interviews: InterviewSession[];
  onOpenInterview: (session: InterviewSession) => void;
  onInterviewDeleted: (id: string) => void;
  onStartNew: () => void;
}

export function HistoryView({
  interviews,
  onOpenInterview,
  onInterviewDeleted,
  onStartNew,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'in_progress'>('all');
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return interviews.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.targetRole.toLowerCase().includes(q) ||
        s.track.toLowerCase().includes(q) ||
        s.difficulty.toLowerCase().includes(q)
      );
    });
  }, [interviews, query, statusFilter]);

  async function handleDelete(id: string) {
    setError(null);
    try {
      await api.deleteInterview(id);
      onInterviewDeleted(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Session History</h1>
          <p className="mt-1 text-sm text-slate-600">
            Reopen any completed executive debrief or continue an in-progress interview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by role or track..."
              className="h-9 pl-9 pr-3 w-56 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/15 shadow-xs"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg shadow-xs">
            {(['all', 'completed', 'in_progress'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-teal-50 text-teal-800 border border-teal-600/30 font-medium'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium border border-transparent'
                }`}
              >
                {st === 'all' ? 'All' : st === 'completed' ? 'Completed' : 'In Progress'}
              </button>
            ))}
          </div>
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        {filtered.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              {interviews.length === 0 ? 'No interview sessions recorded yet' : 'No sessions match your filter'}
            </p>
            {interviews.length === 0 && (
              <button
                type="button"
                onClick={onStartNew}
                className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white transition-colors shadow-xs"
              >
                Start First Session
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="py-3 px-6 font-medium">Role &amp; Format</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Progress / Verdict</th>
                  <th className="py-3 px-4 font-medium text-right">Score</th>
                  <th className="py-3 px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-sm">
                {filtered.map((session) => {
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
                    <tr key={session.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-900">{session.targetRole}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {session.track} · {session.difficulty}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                        {new Date(session.createdAt).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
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
                        {avg !== null ? `${avg}/100` : '—'}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenInterview(session)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors whitespace-nowrap"
                          >
                            <span>{session.status === 'completed' ? 'View Report' : 'Resume'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(session.id)}
                            aria-label={`Delete session ${session.targetRole}`}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
  );
}
