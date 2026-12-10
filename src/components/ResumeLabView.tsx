import React, { useRef, useState } from 'react';
import { FileText, Loader2, Play, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { DifficultyLevel, InterviewTrack, ResumeProfile } from '../types.ts';

interface ResumeLabViewProps {
  resumes: ResumeProfile[];
  defaultRole: string;
  onResumeAdded: (resume: ResumeProfile) => void;
  onResumeDeleted: (id: string) => void;
  onLaunchFromResume: (config: {
    targetRole: string;
    track: InterviewTrack;
    difficulty: DifficultyLevel;
    resumeId: string;
  }) => Promise<void>;
}

const SAMPLE_RESUME = `Jordan Patel
Senior Full-Stack Software Engineer | San Francisco, CA

Summary:
Full-stack engineer with 6+ years building high-throughput web applications, distributed Node.js/TypeScript APIs, and React interfaces.

Experience:
Senior Software Engineer, CloudScale Systems (2022–Present)
- Architected an event-driven billing pipeline using Node.js, PostgreSQL, and Redis, processing 1.4M daily transactions with 99.98% uptime.
- Led frontend migration to React 19 and TypeScript, reducing p95 dashboard load times by 42%.
- Mentored 4 mid-level engineers through design reviews and on-call incident postmortems.

Software Engineer, FinPulse Labs (2020–2022)
- Built real-time portfolio analytics dashboards with WebSockets and PostgreSQL read replicas.
- Implemented OAuth2 / JWT authentication flows and role-based access control across 18 REST services.

Skills:
TypeScript, React, Node.js, Express, PostgreSQL, Redis, Docker, AWS (ECS, RDS, S3), GraphQL, CI/CD, System Design`;

export function ResumeLabView({
  resumes,
  defaultRole,
  onResumeAdded,
  onResumeDeleted,
  onLaunchFromResume,
}: ResumeLabViewProps) {
  const [selectedId, setSelectedId] = useState<string>(resumes[0]?.id || '');
  const [targetRole, setTargetRole] = useState(defaultRole || 'Senior Full-Stack Engineer');
  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [resumeText, setResumeText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [activeJobProgress, setActiveJobProgress] = useState<{
    taskId: string;
    progress: number;
    stage: string;
  } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedResume = resumes.find((r) => r.id === selectedId) || resumes[0] || null;

  function handleFilePicked(picked: File | null) {
    setError(null);
    if (!picked) {
      setFile(null);
      return;
    }
    if (picked.size > 10 * 1024 * 1024) {
      setError('Resume file exceeds the 10 MB size limit.');
      return;
    }
    setFile(picked);
  }

  function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0] || null;
    handleFilePicked(dropped);
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (inputMode === 'file' && !file) {
      setError('Select or drop a PDF, image, or text resume file to analyze.');
      return;
    }
    if (inputMode === 'text' && resumeText.trim().length < 40) {
      setError('Paste at least 40 characters of resume text for analysis.');
      return;
    }

    setAnalyzing(true);
    setActiveJobProgress(null);
    try {
      const { job } = await api.analyzeResumeAsync({
        file: inputMode === 'file' && file ? file : undefined,
        resumeText: inputMode === 'text' ? resumeText : undefined,
        targetRole,
      });

      setActiveJobProgress({
        taskId: job.taskId,
        progress: job.progress,
        stage: job.stage,
      });

      // Poll async job status until completion
      let finishedJob = job;
      for (let attempt = 0; attempt < 90; attempt++) {
        if (finishedJob.status === 'completed' || finishedJob.status === 'failed') break;
        await new Promise((r) => setTimeout(r, 900));
        const res = await api.getJob(job.taskId);
        finishedJob = res.job;
        setActiveJobProgress({
          taskId: finishedJob.taskId,
          progress: finishedJob.progress,
          stage: finishedJob.stage,
        });
      }

      if (finishedJob.status === 'failed') {
        throw new Error(finishedJob.error || 'Resume analysis background job failed.');
      }
      const resume = finishedJob.result?.resume as ResumeProfile | undefined;
      if (!resume) {
        throw new Error('Resume analysis timed out before returning a profile.');
      }

      onResumeAdded(resume);
      setSelectedId(resume.id);
      setFile(null);
      setResumeText('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resume analysis failed.');
    } finally {
      setAnalyzing(false);
      setActiveJobProgress(null);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteResume(id);
      onResumeDeleted(id);
      if (selectedId === id) {
        const next = resumes.find((r) => r.id !== id);
        setSelectedId(next?.id || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove resume.');
    }
  }

  async function handleStartTailored() {
    if (!selectedResume) return;
    setLaunching(true);
    setError(null);
    try {
      await onLaunchFromResume({
        targetRole: selectedResume.targetRole,
        track: 'Full-Loop',
        difficulty: selectedResume.seniorityLevel,
        resumeId: selectedResume.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not launch tailored interview.');
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Resume Intelligence Lab</h1>
        <p className="mt-1 text-sm text-slate-500">
          Upload a PDF or image resume, or paste your background so the Interviewer Agent targets
          real projects, technical claims, and role gaps.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Upload / Paste Form + Saved Resumes */}
        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleAnalyze}
            className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5"
          >
            <div className="flex items-center gap-1 p-1 bg-slate-50 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setInputMode('file');
                  setError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'file'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upload PDF / File
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode('text');
                  setError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'text'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paste Resume Text
              </button>
            </div>

            <div>
              <label htmlFor="rl-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                Target Role
              </label>
              <input
                id="rl-role"
                type="text"
                required
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Senior Backend Engineer"
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {inputMode === 'file' ? (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Resume Document (PDF, PNG, JPG, TXT · max 10 MB)
                  </span>
                  {file && (
                    <button
                      type="button"
                      onClick={() => {
                        setFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-xs text-slate-500 hover:text-slate-800 transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <label
                  htmlFor="rl-file"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-center gap-2 p-6 rounded-lg border border-dashed bg-slate-50 cursor-pointer transition-colors text-center ${
                    isDragging
                      ? 'border-[#0F766E] bg-teal-50'
                      : 'border-slate-300 hover:border-[#0F766E]/70'
                  }`}
                >
                  <Upload className="w-5 h-5 text-slate-400" />
                  <span className="text-sm font-medium text-slate-800 break-all">
                    {file ? file.name : 'Drop PDF resume here or click to browse'}
                  </span>
                  <span className="text-xs text-slate-500">
                    {file
                      ? `${(file.size / 1024).toFixed(1)} KB ready for analysis`
                      : 'Parsed directly by Gemini multimodal document vision'}
                  </span>
                  <input
                    id="rl-file"
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="rl-text" className="text-xs font-medium text-slate-700">
                    Resume Content
                  </label>
                  <button
                    type="button"
                    onClick={() => setResumeText(SAMPLE_RESUME)}
                    className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors whitespace-nowrap"
                  >
                    Load Sample Resume
                  </button>
                </div>
                <textarea
                  id="rl-text"
                  rows={7}
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste your experience, technical stack, and notable projects..."
                  className="w-full p-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] resize-y"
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
              disabled={analyzing}
              className="w-full h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing Resume...</span>
                </>
              ) : (
                <span>Run Resume Intelligence Agent</span>
              )}
            </button>
          </form>

          {/* Saved Resumes */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Analyzed Profiles</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {resumes.length}
              </span>
            </div>
            {resumes.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                Uploaded resumes will appear here for one-click interview targeting.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {resumes.map((item) => {
                  const active = selectedResume?.id === item.id;
                  return (
                    <li
                      key={item.id}
                      className={`px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                        active ? 'bg-teal-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {item.candidateName}
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {item.targetRole} · {item.seniorityLevel} · {item.fileName}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        aria-label={`Delete ${item.fileName}`}
                        className="p-2 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right: Structured Dossier */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-6 sm:p-8">
          {analyzing ? (
            <div className="py-12 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-sm font-medium text-[#0F766E]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {activeJobProgress?.stage ||
                      'Agent 1 (Resume Analyzer) extracting skills, projects & missing skills...'}
                  </span>
                </div>
                {activeJobProgress && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {activeJobProgress.progress}% · Task {activeJobProgress.taskId.slice(0, 8)}
                  </span>
                )}
              </div>
              {activeJobProgress && (
                <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                    style={{ width: `${activeJobProgress.progress}%` }}
                  />
                </div>
              )}
              <div className="space-y-3">
                <div className="h-5 w-1/3 rounded bg-slate-100 animate-pulse" />
                <div className="h-16 w-full rounded bg-slate-100 animate-pulse" />
                <div className="h-24 w-full rounded bg-slate-100 animate-pulse" />
              </div>
            </div>
          ) : !selectedResume ? (
            <div className="py-16 text-center space-y-3">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-900">No resume profile selected</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Analyze a PDF or text resume on the left to inspect extracted education, experience,
                technical and soft skills, certifications, missing skills, and interview focus areas.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-200">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {selectedResume.candidateName}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedResume.targetRole} · {selectedResume.seniorityLevel} ·{' '}
                    <span className="font-mono tabular-nums">
                      {selectedResume.yearsExperience} yrs experience
                    </span>{' '}
                    · {selectedResume.fileName}
                    {selectedResume.modelUsed ? ` · ${selectedResume.modelUsed}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartTailored}
                  disabled={launching}
                  className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-semibold text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  {launching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>Launch Tailored Interview</span>
                </button>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Executive Synthesis</h3>
                <p className="text-sm text-slate-700 leading-relaxed">{selectedResume.summary}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">Technical Skills</h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {(selectedResume.technicalSkills?.length
                      ? selectedResume.technicalSkills
                      : selectedResume.skills
                    ).join(' · ')}
                  </p>
                </div>
                {selectedResume.softSkills && selectedResume.softSkills.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 mb-2">Soft Skills</h3>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {selectedResume.softSkills.join(' · ')}
                    </p>
                  </div>
                )}
              </div>

              {selectedResume.experience && selectedResume.experience.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <h3 className="text-xs font-semibold text-slate-500">Experience</h3>
                  <div className="space-y-3">
                    {selectedResume.experience.map((ex, idx) => (
                      <div key={idx} className="space-y-1">
                        <div className="text-sm font-medium text-slate-900">
                          {ex.role}{' '}
                          <span className="text-slate-500 font-normal">
                            · {ex.company} {ex.duration ? `(${ex.duration})` : ''}
                          </span>
                        </div>
                        {ex.highlights.length > 0 && (
                          <ul className="space-y-1 text-xs text-slate-700 leading-relaxed">
                            {ex.highlights.map((h, i) => (
                              <li key={i}>• {h}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {((selectedResume.education && selectedResume.education.length > 0) ||
                (selectedResume.certifications && selectedResume.certifications.length > 0)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                  {selectedResume.education && selectedResume.education.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-2">Education</h3>
                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {selectedResume.education.map((ed, i) => (
                          <li key={i}>
                            <span className="font-medium text-slate-900">{ed.degree}</span>
                            {ed.institution ? ` · ${ed.institution}` : ''}
                            {ed.year ? ` (${ed.year})` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {selectedResume.certifications && selectedResume.certifications.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-2">Certifications</h3>
                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {selectedResume.certifications.map((cert, i) => (
                          <li key={i}>• {cert}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {selectedResume.projects.length > 0 && (
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">
                    Notable Projects &amp; Deep-Dive Hooks
                  </h3>
                  <div className="space-y-3">
                    {selectedResume.projects.map((proj, idx) => (
                      <div key={idx} className="space-y-0.5">
                        <div className="text-sm font-medium text-slate-900">{proj.name}</div>
                        <p className="text-xs text-slate-700 leading-relaxed">{proj.highlights}</p>
                        {proj.technologies && proj.technologies.length > 0 && (
                          <p className="text-[11px] font-mono text-slate-500">
                            {proj.technologies.join(' · ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                <div>
                  <h3 className="text-xs font-semibold text-emerald-700 mb-2">
                    Verified Strengths
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                    {selectedResume.strengths.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-amber-700 mb-2">
                    Missing Role Skills &amp; Gaps
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                    {(selectedResume.missingSkills && selectedResume.missingSkills.length > 0
                      ? selectedResume.missingSkills
                      : selectedResume.gaps
                    ).map((g, i) => (
                      <li key={i}>• {g}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-[#0F766E] mb-2">
                  Recommended Interview Focus Areas
                </h3>
                <ol className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                  {selectedResume.recommendedFocus.map((topic, i) => (
                    <li key={i}>
                      <span className="font-mono text-slate-500 mr-2">0{i + 1}.</span>
                      {topic}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
