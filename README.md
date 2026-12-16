# ZARA AI — Personal AI Assistant, Multi-Agent Studio & Windows Desktop Software

ZARA is a full-stack TypeScript AI assistant (React 19 + Vite + Express + WebSockets + Electron) ready for:
- **Windows Desktop Software (`.exe` NSIS Installer)** via Electron (`electron/main.cjs`, `electron-builder.json`)
- **PWA Web / Desktop Install** (1-click install via Chrome or Edge with Service Worker + Web App Manifest)
- **Automated GitHub Actions Windows Installer Build** (`.github/workflows/build-software.yml`)

---

## Key Features

- **Multi-Brain AI & Automatic Failover**: Gemini (`GEMINI_API_KEY`), OpenAI-compatible / OpenRouter / Groq (`OPENAI_API_KEY`), OmniRoute (`OMNIROUTE_API_KEY`), FreeLLMAPI (`FREELLMAPI_API_KEY`), and Ollama (`OLLAMA_API_KEY`) with automatic multi-key rotation (`*_API_KEYS`).
- **ZARA Commander + Specialist Sub-Agents**:
  - **YouTube Agent**: AI Script/Story generation, Scene & Character design, Video + Voice generation, Thumbnail + SEO, YouTube Data API research, OAuth upload & scheduling.
  - **Social Media Manager Agent**: Connect social accounts (Facebook, Instagram, Threads, X/Twitter, LinkedIn, TikTok, Discord, Reddit) via OAuth 2.0 or token vault, generate captions/visuals, and schedule/publish posts with confirmation.
  - **Live Agent Conference**: Say *"সব এজেন্টকে কনফারেন্সে অ্যাড করো"* or open the **Conference** tab to meet all agents together with ZARA as Commander.
- **Real Windows Desktop & File Control**: Find and open files/folders across user folders and local drives, launch/close Windows apps, run PowerShell/terminal tasks, and inspect GUI steps with live analysis.
- **Bengali & English Voice**: Continuous VAD microphone input, Gemini voice transcription, Web Speech fallback, and natural voice TTS (`Zephyr` / `Kore`).

---

## Build Installable Windows `.exe` via GitHub

### 1. Push Code to GitHub
```bash
git init
git add .
git commit -m "Prepare ZARA AI Windows installer build"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### 2. Download Windows Installer from GitHub Actions
Every push to `main` / `master` (or manual run in **Actions → Build ZARA AI Software → Run workflow**) automatically compiles and uploads:
- **`ZARA-AI-Windows-Installer`** — Windows x64 NSIS Installer (`ZARA AI Setup x.x.x.exe`)
- **`ZARA-AI-Server-Bundle`** — Production `dist/` + `dist-server/server.mjs`

### 3. Optional: Publish a Tagged GitHub Release
```bash
git tag v1.0.0
git push origin v1.0.0
```
Tagging `v*` automatically creates a GitHub Release with the Windows `.exe` installer attached.

---

## Local Development & Manual Windows Build

### Prerequisites
- **Node.js 22+** (`node -v`) and **npm**

### Install & Configure
```bash
npm install --legacy-peer-deps
cp .env.example .env
```
Add API keys in `.env` OR configure them directly inside the app's **First-Run Setup / Settings → API Keys**. Never commit `.env` or `data/`.

### Run & Verify Locally
```bash
# Type-check TypeScript
npm run lint

# Build frontend (dist/) + bundled backend (dist-server/server.mjs)
npm run build:all

# Start development server on http://localhost:3000
npm run dev

# Or run the production server
npm start
# Or run the bundled production server
npm run start:bundle
```

### Manual Windows `.exe` Installer Build (on a Windows PC)
```bash
npm install --no-save --legacy-peer-deps electron electron-builder
npm run build:all
npx electron-builder --win nsis --publish never --config electron-builder.json
```
Installer output appears in `release/`. Installed Windows apps store data safely under `%APPDATA%\ZARA AI\data`.

---

## Security Notes
- Local desktop mode binds to `127.0.0.1` (no login required on host computer).
- Hosted / LAN mode (`HOST=0.0.0.0`) requires `REMOTE_ACCESS_SECRET` or claiming the first host passcode; unlock attempts are rate-limited.
- Secrets entered in **Settings → API Keys** are stored locally on the server in `data/secrets.json` (excluded from Git via `.gitignore`).
