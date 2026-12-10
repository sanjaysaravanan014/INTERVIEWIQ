import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Loader2,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  AgentCardSummary,
  AgentDetailViewData,
  AgentId,
  AgentStatus,
  BackgroundJob,
  ProviderConfigurationStatus,
} from '../types.ts';

interface MultiAgentSystemViewProps {
  agents: AgentCardSummary[];
  provider: ProviderConfigurationStatus | null;
  jobs: BackgroundJob[];
  wsConnected: boolean;
  onRefresh: () => Promise<void>;
  onProviderUpdated: (provider: ProviderConfigurationStatus) => void;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never run';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function StatusLabel({ status }: { status: AgentStatus }) {
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] animate-pulse" />
        Processing
      </span>
    );
  }
  if (status === 'completed') {
    return <span className="text-xs font-medium text-emerald-700">Completed</span>;
  }
  if (status === 'failed') {
    return <span className="text-xs font-medium text-rose-600">Failed</span>;
  }
  return <span className="text-xs font-medium text-slate-500">Idle</span>;
}

function executionModeLabel(mode: AgentCardSummary['executionMode']): string {
  if (mode === 'async_queue') return 'Async Background Queue';
  if (mode === 'parallel_conditional') return 'Conditional Parallel';
  return 'Sequential Handoff';
}

export function MultiAgentSystemView({
  agents,
  provider,
  jobs,
  wsConnected,
  onRefresh,
  onProviderUpdated,
}: MultiAgentSystemViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | null>(null);
  const [detail, setDetail] = useState<AgentDetailViewData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{
    connected: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);

  const loadAgentDetail = useCallback(async (agentId: AgentId) => {
    setLoadingDetail(true);
    try {
      const data = await api.getAgentDetail(agentId);
      setDetail(data);
    } catch (err) {
      console.error('Failed to load agent detail:', err);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedAgentId) {
      loadAgentDetail(selectedAgentId);
    } else {
      setDetail(null);
      setExpandedRunId(null);
    }
  }, [selectedAgentId, loadAgentDetail, agents]);

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
      if (selectedAgentId) {
        await loadAgentDetail(selectedAgentId);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleModelChange(field: 'primaryModel' | 'fastModel', value: string) {
    setSavingModel(true);
    try {
      const res = await api.updateAgentConfig({ [field]: value });
      onProviderUpdated(res.provider);
    } finally {
      setSavingModel(false);
    }
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await api.testAiConnection();
      setConnResult({
        connected: res.connected,
        latencyMs: res.latencyMs,
        message: res.connected
          ? `Connected to ${res.providerName} (${res.pricingTier}) in ${res.latencyMs}ms · Active models: ${res.models.join(', ')}`
          : res.error || 'Connection test failed.',
      });
    } catch (err) {
      setConnResult({
        connected: false,
        message: err instanceof Error ? err.message : 'Unable to reach AI provider.',
      });
    } finally {
      setTestingConn(false);
    }
  }

  // Individual Agent Details Page
  if (selectedAgentId) {
    const activeAgent = detail?.agent || agents.find((a) => a.id === selectedAgentId);

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedAgentId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Multi-Agent System</span>
            </button>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {activeAgent ? `Agent 0${activeAgent.order}. ${activeAgent.name}` : 'Agent Inspector'}
            </h1>
            {activeAgent && (
              <p className="text-xs text-slate-500">
                {activeAgent.shortRole} · {executionModeLabel(activeAgent.executionMode)} ·{' '}
                <StatusLabel status={activeAgent.status} />
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 shadow-xs text-xs font-medium text-slate-700 transition-colors inline-flex items-center gap-2 self-start whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>

        {loadingDetail && !detail ? (
          <div className="h-48 rounded-xl bg-white border border-slate-200 shadow-xs animate-pulse" />
        ) : detail ? (
          <>
            {/* Usage & Free-Tier Cost Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                <div className="text-xs text-slate-500">Completed / Failed</div>
                <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {detail.usage.completedCalls}
                  <span className="text-sm font-normal text-rose-600 ml-1.5">
                    / {detail.usage.failedCalls}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {detail.usage.totalCalls} total invocations
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                <div className="text-xs text-slate-500">Average Latency</div>
                <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {detail.usage.avgLatencyMs > 0
                    ? `${(detail.usage.avgLatencyMs / 1000).toFixed(2)}s`
                    : '—'}
                </div>
                <div className="mt-1 text-xs text-slate-500">Successful calls</div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                <div className="text-xs text-slate-500">Total Tokens</div>
                <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {detail.usage.totalTokens.toLocaleString()}
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {detail.usage.promptTokens.toLocaleString()} in ·{' '}
                  {detail.usage.completionTokens.toLocaleString()} out
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                <div className="text-xs text-slate-500">API Cost</div>
                <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
                  $0.00
                </div>
                <div className="mt-1 text-xs text-slate-500">Free-Tier Gemini Models</div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                <div className="text-xs text-slate-500">Last Execution</div>
                <div className="mt-2 text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {formatTimestamp(detail.agent.lastExecutionTime)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {provider?.primaryModel || 'gemini-4-hydrogen'}
                </div>
              </div>
            </div>

            {/* Instructions + Input/Output Contracts */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">System Instructions</h2>
                  <p className="mt-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-lg p-4 font-mono">
                    {detail.agent.systemInstructions}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-200">
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">
                    Core Responsibilities
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    {detail.agent.responsibilities.map((item, i) => (
                      <li key={i}>• {item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Agent Data Contracts</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Strict JSON interfaces enforced by the Multi-Agent Orchestrator.
                  </p>
                </div>

                <div>
                  <div className="text-xs font-medium text-[#0F766E] mb-1.5">Input Schema</div>
                  <pre className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">
                    {detail.agent.inputSpec}
                  </pre>
                </div>

                <div>
                  <div className="text-xs font-medium text-emerald-700 mb-1.5">Output Schema</div>
                  <pre className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">
                    {detail.agent.outputSpec}
                  </pre>
                </div>
              </div>
            </div>

            {/* Execution History Table */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Execution History</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click any execution row to inspect sanitized agent input and output payloads.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {detail.history.length} records
                </span>
              </div>

              {detail.history.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-slate-500">
                  No executions recorded yet for this agent. Run a resume analysis or live interview
                  turn to observe live telemetry.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {detail.history.map((run) => {
                    const expanded = expandedRunId === run.id;
                    return (
                      <div key={run.id} className="text-xs">
                        <button
                          type="button"
                          onClick={() => setExpandedRunId(expanded ? null : run.id)}
                          className="w-full px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 transition-colors text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span
                              className={
                                run.status === 'completed'
                                  ? 'text-emerald-700 font-medium shrink-0'
                                  : 'text-rose-600 font-medium shrink-0'
                              }
                            >
                              {run.status === 'completed' ? 'Completed' : 'Failed'}
                            </span>
                            <span className="text-slate-700 truncate">{run.resultPreview}</span>
                          </div>
                          <div className="flex items-center gap-4 text-slate-500 font-mono tabular-nums shrink-0">
                            <span>{run.model}</span>
                            <span>{(run.durationMs / 1000).toFixed(2)}s</span>
                            <span>{run.totalTokens.toLocaleString()} tok</span>
                            <span className="text-emerald-700">$0.00</span>
                            <span>{formatTimestamp(run.completedAt)}</span>
                          </div>
                        </button>

                        {expanded && (
                          <div className="px-6 pb-5 pt-3 bg-slate-50 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-4">
                            <div>
                              <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                                Agent Input Summary
                              </div>
                              <pre className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 rounded-lg p-3 overflow-x-auto">
                                {JSON.stringify(run.inputSummary, null, 2)}
                              </pre>
                            </div>
                            <div>
                              <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                                {run.status === 'completed'
                                  ? 'Agent Output Summary'
                                  : 'Error Diagnostic'}
                              </div>
                              <pre className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 rounded-lg p-3 overflow-x-auto">
                                {run.status === 'completed'
                                  ? JSON.stringify(run.outputSummary || {}, null, 2)
                                  : run.errorMessage || 'Unknown error'}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Error Logs */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Error Logs</h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {detail.errorLogs.length} errors
                </span>
              </div>
              {detail.errorLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Zero failures logged for this agent in the current workspace.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {detail.errorLogs.map((errRun) => (
                    <li
                      key={errRun.id}
                      className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-rose-700 font-mono tabular-nums">
                        <span>{errRun.model}</span>
                        <span>{formatTimestamp(errRun.completedAt)}</span>
                      </div>
                      <div className="text-rose-800 leading-relaxed">{errRun.errorMessage}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </div>
    );
  }

  // Main Multi-Agent AI System Overview (7 Agent Cards)
  const totalCompleted = agents.reduce((acc, a) => acc + a.completedTasks, 0);
  const totalFailed = agents.reduce((acc, a) => acc + a.failedTasks, 0);
  const totalTokens = agents.reduce((acc, a) => acc + a.totalTokens, 0);
  const activeProcessingCount = agents.filter((a) => a.status === 'processing').length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Multi-Agent AI System
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Seven specialized free-tier AI agents coordinated by a central orchestrator with live
            WebSocket status updates and async background processing.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            {wsConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700 font-medium">Live Stream</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                <span>Reconnecting</span>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testingConn}
            className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-semibold text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {testingConn ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Activity className="w-3.5 h-3.5" />
            )}
            <span>Test Free AI Connection</span>
          </button>
        </div>
      </div>

      {/* Free-Tier Provider Configuration Strip */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Cpu className="w-4 h-4 text-[#0F766E]" />
              <span>{provider?.providerName || 'Gemini Free Tier (AI Studio)'}</span>
              <span className="text-slate-300">·</span>
              <span className="bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-full font-mono text-xs font-medium">
                {provider?.pricingTier || 'Free Tier ($0.00)'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {provider?.setupInstructions?.[0] ||
                'All 7 agents execute on free-tier Gemini models with zero API billing required.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label
                htmlFor="ma-primary-model"
                className="block text-[11px] text-slate-500 mb-1"
              >
                Primary Agent Model (Free)
              </label>
              <select
                id="ma-primary-model"
                disabled={savingModel}
                value={provider?.primaryModel || 'gemini-4-hydrogen'}
                onChange={(e) => handleModelChange('primaryModel', e.target.value)}
                className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#0F766E]"
              >
                {(provider?.availableFreeModels || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} — $0.00
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ma-fast-model" className="block text-[11px] text-slate-500 mb-1">
                Parallel Fast Model (Free)
              </label>
              <select
                id="ma-fast-model"
                disabled={savingModel}
                value={provider?.fastModel || 'gemini-3.1-flash-lite'}
                onChange={(e) => handleModelChange('fastModel', e.target.value)}
                className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#0F766E]"
              >
                {(provider?.availableFreeModels || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} — $0.00
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Connection Test Banner or Missing Key Notice */}
        {provider && !provider.configured && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1.5">
            <div className="font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>AI Key Setup Required</span>
            </div>
            {provider.setupInstructions.map((line, i) => (
              <p key={i} className="text-amber-800/90">
                {line}
              </p>
            ))}
          </div>
        )}

        {connResult && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              connResult.connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {connResult.connected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{connResult.message}</span>
          </div>
        )}

        {/* System-Wide KPI Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500">Orchestrated Tasks</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
              {totalCompleted}
              <span className="text-xs font-normal text-slate-500 ml-1.5">
                completed · {totalFailed} failed
              </span>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Active Agents Now</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
              {activeProcessingCount}
              <span className="text-xs font-normal text-slate-500 ml-1.5">/ 7 specialized</span>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Cumulative Tokens</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
              {totalTokens.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Total API Cost</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700">
              $0.00
              <span className="text-xs font-normal text-slate-500 ml-1.5">
                Free Voice: {provider?.ttsModel || 'gemini-3.8-flash-lite-tts'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 7 Specialized Agent Cards */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Seven Specialized Interview Agents
          </h2>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => setSelectedAgentId(agent.id)}
              className="text-left bg-white hover:bg-slate-50 border border-slate-200 hover:border-[#0F766E]/60 rounded-xl shadow-xs p-5 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    0{agent.order}. {executionModeLabel(agent.executionMode)}
                  </span>
                  <StatusLabel status={agent.status} />
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{agent.name}</h3>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed line-clamp-3">
                    {agent.responsibility}
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">Completed</div>
                    <div className="font-mono tabular-nums text-slate-900 font-semibold">
                      {agent.completedTasks}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Failed</div>
                    <div
                      className={`font-mono tabular-nums font-semibold ${
                        agent.failedTasks > 0 ? 'text-rose-600' : 'text-slate-400'
                      }`}
                    >
                      {agent.failedTasks}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Last Run</div>
                    <div className="font-mono tabular-nums text-slate-700">
                      {formatTimestamp(agent.lastExecutionTime)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 truncate">
                  {agent.latestError ? (
                    <span className="text-rose-600">Error: {agent.latestError}</span>
                  ) : agent.latestResult ? (
                    <span>Latest: {agent.latestResult}</span>
                  ) : (
                    <span className="text-slate-400">Awaiting first workflow invocation</span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#0F766E] font-medium">
                  <span>Inspect instructions, I/O &amp; logs</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Async Background Processing Queue */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Background Task Queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Asynchronous workers for PDF resume parsing and full-session report generation.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">{jobs.length} tasks</span>
        </div>

        {jobs.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            No background tasks queued yet. Upload a PDF resume in Resume Lab or finish an interview
            to see async task execution here.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {jobs.slice(0, 8).map((job) => (
              <div
                key={job.taskId}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {job.type === 'resume_analysis'
                        ? 'Resume Parsing & Agent 1 Analysis'
                        : 'Final Performance Report (Agent 7)'}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {job.taskId.slice(0, 8)}
                    </span>
                  </div>
                  <div className="text-slate-500 truncate">
                    {job.error ? `Failed: ${job.error}` : job.stage}
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="w-28 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        job.status === 'failed'
                          ? 'bg-rose-500'
                          : job.status === 'completed'
                            ? 'bg-emerald-500'
                            : 'bg-[#0F766E]'
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  <span className="font-mono tabular-nums text-slate-700 w-9 text-right">
                    {job.progress}%
                  </span>
                  <span
                    className={`font-medium w-20 text-right ${
                      job.status === 'completed'
                        ? 'text-emerald-700'
                        : job.status === 'failed'
                          ? 'text-rose-600'
                          : 'text-[#0F766E]'
                    }`}
                  >
                    {job.status === 'completed'
                      ? 'Completed'
                      : job.status === 'failed'
                        ? 'Failed'
                        : job.status === 'processing'
                          ? 'Running'
                          : 'Queued'}
                  </span>
                  <span className="text-slate-500 font-mono tabular-nums hidden md:inline">
                    <Clock className="w-3 h-3 inline mr-1" />
                    {formatTimestamp(job.updatedAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
