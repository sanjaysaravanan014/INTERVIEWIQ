# InterviewIQ — Multi-Agent Smart Interview System

An AI-powered mock interview platform with a coordinated multi-agent hiring panel, resume intelligence, adaptive voice/text interviews, speech delivery telemetry, and executive hiring debriefs.

## Features

- **Resume Intelligence Agent**: Parses PDF or pasted resumes to extract skills, project depth, experience, and role gaps.
- **Question Generator & Adaptive Interviewer**: Generates tailored Technical, System Design, HR & Behavioral, and Full-Loop questions and adapts difficulty dynamically after each turn.
- **Answer Evaluator & Speech Delivery Analyst**: Scores technical accuracy, relevance, completeness, depth, and problem-solving alongside WPM, filler words, and pacing.
- **Natural Voice Synthesis & Transcription**: Uses Gemini TTS (`gemini-3.8-flash-lite-tts`) with persona-matched voices and automatic browser `Natural`/`Neural` fallback, plus `MediaRecorder` + Gemini STT (`/api/stt`) fallback when browser `SpeechRecognition` is unavailable.
- **Hiring Committee Analytics**: Multi-turn competency radar, score trends, and actionable preparation roadmaps.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Recharts, Lucide Icons
- **Backend**: Node.js, Express, WebSocket (`ws`), `tsx`, `@google/genai`

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install --legacy-peer-deps
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and set your Gemini API key:
   ```env
   GEMINI_API_KEY="your_gemini_api_key"
   FREE_AI_MODEL="gemini-3.5-flash-lite"
   FREE_FAST_MODEL="gemini-3.5-flash-lite"
   APP_URL="http://localhost:3000"
   ```
3. **Run in development**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Deploy to Render

- **Build Command**: `npm install --legacy-peer-deps && npm run build`
- **Start Command**: `npx tsx server.ts`
- **Environment Variables**:
  - `GEMINI_API_KEY`
  - `FREE_AI_MODEL=gemini-3.5-flash-lite`
  - `FREE_FAST_MODEL=gemini-3.5-flash-lite`
  - `NODE_ENV=production`
