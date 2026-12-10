import React, { useState } from 'react';
import { ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import { api, setAuthToken } from '../lib/api.ts';
import type { User } from '../types.ts';

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleTitle, setRoleTitle] = useState('Senior Full-Stack Engineer');
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result =
        mode === 'register'
          ? await api.register({ name, email, password, roleTitle })
          : await api.login({ email, password });
      setAuthToken(result.token);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGuestStart() {
    setError(null);
    setGuestLoading(true);
    try {
      const result = await api.guestSignIn(roleTitle);
      setAuthToken(result.token);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start guest session.');
    } finally {
      setGuestLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <header className="h-16 px-6 lg:px-12 bg-white border-b border-slate-200 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center">
            IQ
          </span>
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            InterviewIQ
          </span>
        </div>
        <span className="text-xs text-slate-500 hidden sm:inline whitespace-nowrap">
          Multi-Agent Smart Interview System
        </span>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-12 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
        {/* Left column: Value Architecture */}
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-semibold text-[#0F766E] tracking-wide">
              Technical · System Design · HR &amp; Behavioral
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] text-balance max-w-2xl">
              Practice interviews with a coordinated multi-agent hiring panel
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Upload your PDF resume, run adaptive voice or text interviews, and receive calibrated
              rubric evaluations, speech delivery telemetry, and an executive hiring debrief.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 pt-4 border-t border-slate-200">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                01. Resume Intelligence Agent
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Parses PDF or text resumes to extract project depth, skill signals, and role gaps
                that shape every question.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                02. Adaptive Interviewer Agent
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Escalates architecture rigor or probes missed fundamentals dynamically after each
                turn.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                03. Speech &amp; Delivery Analyst
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Tracks speaking pace (WPM), filler words, and live audio clarity across every spoken
                turn.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                04. Hiring Committee Analytics
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Synthesizes multi-turn rubrics into a hiring verdict, competency radar, and
                targeted preparation roadmap.
              </p>
            </div>
          </div>
        </div>

        {/* Right column: Auth Card */}
        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 shadow-sm rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-600/15"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-600/15"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-600/15"
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-role"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Target Role
                  </label>
                  <input
                    id="auth-role"
                    type="text"
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="Senior Full-Stack Engineer"
                    className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-teal-600/15"
                  />
                </div>
              )}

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
                disabled={loading || guestLoading}
                className="w-full h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>{mode === 'register' ? 'Create Account' : 'Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-3 bg-white text-slate-500">or jump straight in</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGuestStart}
              disabled={loading || guestLoading}
              className="w-full h-10 px-4 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-50 text-sm font-medium text-slate-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {guestLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span>Continue as Guest Candidate</span>
              )}
            </button>

            <p className="text-xs text-slate-500 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Sessions are authenticated on the server; API credentials never leave the backend.</span>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
