import type { DifficultyLevel, ResumeProfile } from '../../src/types.ts';
import { invokeStructuredAgent } from '../services/grokClient.ts';
import type { ParsedResumeInput } from '../services/resumeParser.ts';
import { executeTrackedAgent, getAgentMetadata } from './registry.ts';

const VALID_LEVELS: DifficultyLevel[] = ['Junior', 'Mid-Level', 'Senior', 'Staff'];

const RESUME_JSON_SCHEMA = `{
  "candidateName": "string",
  "summary": "string (2-3 sentence executive synthesis grounded strictly in the resume)",
  "yearsExperience": "number",
  "seniorityLevel": "Junior | Mid-Level | Senior | Staff",
  "education": [{ "institution": "string", "degree": "string", "year": "string" }],
  "experience": [{ "company": "string", "role": "string", "duration": "string", "highlights": ["string"] }],
  "technicalSkills": ["string"],
  "softSkills": ["string"],
  "projects": [{ "name": "string", "highlights": "string", "technologies": ["string"] }],
  "certifications": ["string"],
  "missingSkills": ["string (skills expected for targetRole not clearly evidenced in resume)"],
  "strengths": ["string"],
  "gaps": ["string (technical or leadership claims to verify in interview)"],
  "recommendedFocus": ["string (4-5 concrete interview focus areas)"]
}`;

export async function runResumeAnalyzerAgent(params: {
  userId: string;
  targetRole: string;
  parsedInput: ParsedResumeInput;
}): Promise<{
  profileData: Omit<ResumeProfile, 'id' | 'userId' | 'fileName' | 'targetRole' | 'analyzedAt'>;
  provider: string;
  model: string;
}> {
  const meta = getAgentMetadata('resume_analyzer');
  const hasExtractedText = params.parsedInput.extractedText.length >= 40;

  const images =
    params.parsedInput.fileBase64 &&
    params.parsedInput.fileMimeType &&
    params.parsedInput.fileMimeType.startsWith('image/')
      ? [
          {
            mimeType: params.parsedInput.fileMimeType,
            base64Data: params.parsedInput.fileBase64,
            dataUrl: `data:${params.parsedInput.fileMimeType};base64,${params.parsedInput.fileBase64}`,
          },
        ]
      : undefined;

  const pdfAttachment =
    !hasExtractedText &&
    params.parsedInput.fileBase64 &&
    params.parsedInput.fileMimeType === 'application/pdf'
      ? {
          mimeType: 'application/pdf',
          base64Data: params.parsedInput.fileBase64,
        }
      : undefined;

  const userPrompt = `Target Role: ${params.targetRole}
Source File: ${params.parsedInput.fileName} (extraction: ${params.parsedInput.extractionMethod}${
    params.parsedInput.pageCount ? `, ${params.parsedInput.pageCount} pages` : ''
  })

${
  hasExtractedText
    ? `Extracted Resume Text:\n${params.parsedInput.extractedText.slice(0, 12000)}`
    : 'Analyze the attached resume document carefully and extract all visible candidate information, education, experience, skills, projects, and certifications.'
}`;

  const result = await executeTrackedAgent<any>({
    agentId: 'resume_analyzer',
    userId: params.userId,
    inputSummary: {
      targetRole: params.targetRole,
      fileName: params.parsedInput.fileName,
      extractionMethod: params.parsedInput.extractionMethod,
      extractedChars: params.parsedInput.extractedText.length,
    },
    summarizeResult: (data) => ({
      preview: `Extracted profile for ${data?.candidateName || 'Candidate'} (${
        Array.isArray(data?.technicalSkills) ? data.technicalSkills.length : 0
      } technical skills, ${Array.isArray(data?.missingSkills) ? data.missingSkills.length : 0} missing skills).`,
      outputSummary: {
        candidateName: data?.candidateName,
        seniorityLevel: data?.seniorityLevel,
        yearsExperience: data?.yearsExperience,
        technicalSkillsCount: Array.isArray(data?.technicalSkills) ? data.technicalSkills.length : 0,
        projectsCount: Array.isArray(data?.projects) ? data.projects.length : 0,
        missingSkills: Array.isArray(data?.missingSkills) ? data.missingSkills.slice(0, 5) : [],
      },
    }),
    run: () =>
      invokeStructuredAgent<any>({
        agentLabel: meta.name,
        systemPrompt: meta.systemInstructions,
        userPrompt,
        jsonSchemaDescription: RESUME_JSON_SCHEMA,
        images,
        pdfAttachment,
        preferFast: true,
      }),
  });

  const raw = result.data || {};
  const technicalSkills = Array.isArray(raw.technicalSkills)
    ? raw.technicalSkills.map(String).filter(Boolean).slice(0, 20)
    : [];
  const softSkills = Array.isArray(raw.softSkills)
    ? raw.softSkills.map(String).filter(Boolean).slice(0, 12)
    : [];
  const combinedSkills = Array.from(new Set([...technicalSkills, ...softSkills])).slice(0, 22);

  const seniorityLevel: DifficultyLevel = VALID_LEVELS.includes(raw.seniorityLevel)
    ? raw.seniorityLevel
    : 'Mid-Level';

  return {
    profileData: {
      candidateName: String(raw.candidateName || 'Candidate').slice(0, 80),
      summary: String(raw.summary || 'Candidate profile synthesized from uploaded resume.'),
      yearsExperience: Math.max(0, Math.min(45, Number(raw.yearsExperience) || 0)),
      seniorityLevel,
      skills: combinedSkills.length > 0 ? combinedSkills : ['Software Engineering'],
      technicalSkills,
      softSkills,
      education: Array.isArray(raw.education)
        ? raw.education.slice(0, 6).map((e: any) => ({
            institution: String(e?.institution || ''),
            degree: String(e?.degree || ''),
            year: e?.year ? String(e.year) : undefined,
          }))
        : [],
      experience: Array.isArray(raw.experience)
        ? raw.experience.slice(0, 8).map((ex: any) => ({
            company: String(ex?.company || ''),
            role: String(ex?.role || ''),
            duration: String(ex?.duration || ''),
            highlights: Array.isArray(ex?.highlights)
              ? ex.highlights.map(String).slice(0, 4)
              : [],
          }))
        : [],
      certifications: Array.isArray(raw.certifications)
        ? raw.certifications.map(String).filter(Boolean).slice(0, 10)
        : [],
      missingSkills: Array.isArray(raw.missingSkills)
        ? raw.missingSkills.map(String).filter(Boolean).slice(0, 8)
        : [],
      projects: Array.isArray(raw.projects)
        ? raw.projects.slice(0, 6).map((p: any) => ({
            name: String(p?.name || 'Project'),
            highlights: String(p?.highlights || ''),
            technologies: Array.isArray(p?.technologies) ? p.technologies.map(String).slice(0, 6) : [],
          }))
        : [],
      strengths: Array.isArray(raw.strengths) ? raw.strengths.map(String).slice(0, 6) : [],
      gaps: Array.isArray(raw.gaps) ? raw.gaps.map(String).slice(0, 6) : [],
      recommendedFocus: Array.isArray(raw.recommendedFocus)
        ? raw.recommendedFocus.map(String).slice(0, 6)
        : [],
      providerUsed: result.provider,
      modelUsed: result.model,
    },
    provider: result.provider,
    model: result.model,
  };
}
