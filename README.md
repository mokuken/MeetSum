# Meetsum (Windows)

Meetsum is a Windows desktop app (Electron + React) that helps you turn meeting recordings into a transcript and an AI summary - without uploading your video to a cloud service.

## What it does
- **Upload a video** (MP4/MKV/MOV/WebM/AVI/M4V/MPEG/WMV/FLV/TS). Preview it in-app; if your codec isn't playable in Chromium, transcription still works via FFmpeg.
- **Transcribe locally** with **whisper.cpp**. Choose **CPU** (default) or **GPU (Vulkan)** in Settings. Both engines are bundled with the app and auto-installed locally on first launch. Output includes timestamps, optional stereo speaker labels, search, click-to-seek, and export (TXT/SRT).
- **Summarize with OpenCode** using the managed **OpenCode CLI** (downloaded on demand). Produces a structured Markdown summary (Overview, Participants, Discussion Points, Decisions, Action Items, Issues/Concerns, Next Steps).
- **Exports**: copy/export transcript/summary as needed. Originals are never modified/deleted.

## Requirements (development)
- Windows 10/11 (x64)
- Node.js 24+ and npm (project was developed with Node 24.21.0 / npm 11.19.0)
- Internet access on first run to download: **OpenCode runtime** (~135 MB) and a **Whisper model** (e.g. `small.en` ~466 MB). CPU and Vulkan GPU Whisper engines are bundled with the app.
- For **GPU transcription (optional)**: a compatible Vulkan-capable GPU and up-to-date graphics drivers (Vulkan runtime). If GPU mode fails on your system, switch back to CPU.

Note: FFmpeg is bundled from `ffmpeg-static` in dev; for packaging it is copied into `buildResources/ffmpeg` by `scripts/prepare-dist.cjs`. Whisper CPU/GPU engine bundles are also prepared into `buildResources/whisper/*` by the same script.

## Run in development
```powershell
npm install
npm run dev
```

The app stores data under `%LOCALAPPDATA%\MeetingSummarizer` (runtime, models, cache, temp, logs, session, settings), regardless of the install location. Override with `MEETSUM_DATA_DIR` if needed.

## First-time setup in the app
1. **Transcription (Settings -> Transcription)**
   - Choose **Transcription device**: **CPU** (recommended) or **GPU (Vulkan)**.
   - CPU/GPU Whisper engines are bundled and auto-installed locally on first launch (you can also click setup in Settings).
   - Download a model (default **small.en**).
   - Optional: choose language (ignored for `.en` models) and toggle speaker separation (stereo only).
   - GPU note: the Vulkan GPU engine is bundled, but compatibility depends on your GPU/driver. CPU remains available as a fallback.
2. **AI summary (Settings -> AI Summary)**
   - Click **Set up OpenCode** to download the managed runtime.
   - Click **Configure provider** and complete `opencode auth login` in the opened console window (sign in to a provider like Google/OpenRouter/etc.). Return to the app and click **Recheck**.
   - Optional: set **Summary language** to force the output language, even when the transcript is in another language. **Same as transcript** keeps the original language.
   - Optional: set **Preferred model** (e.g. `provider/model`). Leave blank for OpenCode default.

You can verify providers from a shell using the managed binary path shown in Settings, or by running the configure script created at `%LOCALAPPDATA%\MeetingSummarizer\configure-opencode.cmd`.

## Build & package (Windows installer)
```powershell
npm install
npm run package
```

Output goes to `release/Meetsum-Setup-<version>.exe`. The script runs `electron-vite build`, prepares bundled FFmpeg + Whisper CPU/GPU engines via `scripts/prepare-dist.cjs`, then runs `electron-builder --win nsis`.

The installer:
- Installs per user (no admin rights required) and lets you choose the install folder.
- Creates Start Menu and desktop shortcuts.
- Includes an uninstaller. User data in `%LOCALAPPDATA%\MeetingSummarizer` is kept on uninstall so recordings and settings are not lost.

To build an unpacked directory for quick testing:
```powershell
npm run package:dir
```

## Usage
1. Click **Upload video** (or drop a file onto the video panel).
2. Click **Transcribe audio**. Progress shows extraction + transcription; you can cancel.
3. After transcription, click **Generate summary**. The summary appears in the **AI Summary** tab.
4. Export transcript/summary from their panels as needed.

## Troubleshooting
- **"Whisper engine/model not installed"**: open Settings -> Transcription and complete setup.
- **Summaries failing with auth errors**: OpenCode works without signing in using its free models. If you want another provider, open Settings -> AI Summary -> Connect provider, sign in, then click Recheck.
- **OpenCode not found after packaging**: the app downloads the runtime into `%LOCALAPPDATA%\MeetingSummarizer\runtime\opencode` on first use (same as dev). Ensure the machine has internet on first summary run, or pre-populate that folder.
- **Video preview fails**: some codecs won't play in Chromium; transcription still uses FFmpeg audio extraction.
- **Large files / long meetings**: transcription is local and can take time; keep the app open during processing.

## Data & privacy
- Recordings and transcripts stay on your machine, in `%LOCALAPPDATA%\MeetingSummarizer`.
- Only transcript text is sent to your configured AI provider when you generate a summary (via OpenCode).
- Temp audio is cleaned after transcription; you can also clean from Settings -> Storage.
