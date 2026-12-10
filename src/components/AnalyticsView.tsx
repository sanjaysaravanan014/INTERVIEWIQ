import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
import { BarChart3 } from 'lucide-react';
import type { AnalyticsOverview } from '../types.ts';

interface AnalyticsViewProps {
  analytics: AnalyticsOverview | null;
  onStartInterview: () => void;
}

export function AnalyticsView({ analytics, onStartInterview }: AnalyticsViewProps) {
  if (!analytics || analytics.totalQuestionsAnswered === 0) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Performance Analytics</h1>
          <p className="mt-1 text-sm text-slate-500">
            Track readiness progression, competency balance, and speaking delivery across sessions.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-14 text-center space-y-4">
          <BarChart3 className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              No evaluated interview data yet
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Answer questions in a live interview session to populate real score trends, radar
              competencies, and speaking cadence analytics.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartInterview}
            className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-semibold text-white transition-colors"
          >
            Start First Interview
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Performance Analytics</h1>
        <p className="mt-1 text-sm text-slate-500">
          Aggregated evaluation rubrics and delivery metrics across{' '}
          <span className="font-mono tabular-nums text-slate-900">{analytics.totalSessions}</span>{' '}
          interview sessions.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
          <div className="text-xs text-slate-500">Overall Average</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics.averageScore}/100
          </div>
          <div className="mt-1 text-xs text-slate-500">All evaluated questions</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
          <div className="text-xs text-slate-500">Completed Debriefs</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics.completedSessions}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            of {analytics.totalSessions} total sessions
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
          <div className="text-xs text-slate-500">Mean Voice Pace</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics.averageWpm > 0 ? `${analytics.averageWpm} WPM` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Ideal pace 125–155 WPM</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
          <div className="text-xs text-slate-500">Avg Filler Words</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {analytics.averageWpm > 0 ? analytics.averageFillerRate : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Per voice response</div>
        </div>
      </div>

      {/* Charts Row 1: Trend + Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-6">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-slate-900">Readiness Score Progression</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Overall, Technical, and Communication trajectories by session
            </p>
          </div>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={analytics.scoreTrend} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="overallGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F766E" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0F766E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#475569', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#0F172A',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="overall"
                  name="Overall"
                  stroke="#0F766E"
                  strokeWidth={2}
                  fill="url(#overallGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="technical"
                  name="Technical"
                  stroke="#0D9488"
                  strokeWidth={1.5}
                  fillOpacity={0}
                />
                <Area
                  type="monotone"
                  dataKey="communication"
                  name="Communication"
                  stroke="#D97706"
                  strokeWidth={1.5}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-6">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-slate-900">Competency Balance</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mean rubric ratings across all evaluated questions
            </p>
          </div>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height={280}>
              <RadarChart data={analytics.competencyAverages} outerRadius="72%">
                <PolarGrid stroke="#E2E8F0" />
                <PolarAngleAxis dataKey="subject" tick={{ fill: '#475569', fontSize: 11 }} />
                <PolarRadiusAxis
                  angle={90}
                  domain={[0, 100]}
                  tick={{ fill: '#475569', fontSize: 10 }}
                />
                <Radar
                  name="Average"
                  dataKey="score"
                  stroke="#0F766E"
                  fill="#0D9488"
                  fillOpacity={0.22}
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

      {/* Track Performance Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
        <div className="mb-5">
          <h2 className="text-sm font-semibold text-slate-900">Performance by Interview Track</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Average readiness score grouped by interview format
          </p>
        </div>
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={analytics.trackBreakdown} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="track" tick={{ fill: '#475569', fontSize: 11 }} />
              <YAxis domain={[0, 100]} tick={{ fill: '#475569', fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#0F172A',
                }}
              />
              <Bar dataKey="avgScore" name="Avg Score" fill="#0F766E" radius={[6, 6, 0, 0]} maxBarSize={56} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
