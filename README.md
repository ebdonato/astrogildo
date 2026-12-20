# Astrogildo

A local Windows 10/11 desktop AI personal assistant featuring real-time voice interaction, a visual `ArtifactPanel`, iterative image & YouTube `ThumbnailBoard` generation, optional web search, customizable `Personality` profiles, a floating `MascotWindow`, and opt-in Windows `ComputerUseMode`.

## Features

- **Real-time Voice & Text (`Session`)**:
  - Main-process WebSocket proxy for **OpenAI Realtime API** and **Gemini Multimodal Live API** (with 24 kHz → 16 kHz input downsampling) — see [ADR-0002](docs/adr/0002-main-process-realtime-websocket-proxy.md).
  - 24 kHz PCM16 `AudioWorklet` capture (AEC, noise suppression, AGC) and cancelable playback queue for instant *barge-in* over `MessageChannelMain`.
  - Switch voice providers (`openai` ↔ `gemini`) at runtime without losing `Session` history or artifacts.
  - Shared SVG `Avatar` reacting to `AvatarState` (`idle`, `listening`, `thinking`, `speaking`, `working`, `error`) and audio RMS.
- **Global `VoiceInputMode` (`HotkeyManager`)**:
  - **Push-to-Talk** (`F9` default) via `uiohook-napi` with a 250 ms post-release tail before committing the turn.
  - **Toggle** (`Ctrl+Shift+Space` default) with server VAD and automatic fallback to Electron `globalShortcut` if the native hook is unavailable.
- **Dual-Window Architecture & System Tray**:
  - `MainWindow` hides to tray/mascot on close, keeping the active `Session` and audio pipeline running — see [ADR-0001](docs/adr/0001-dual-window-mascot-architecture.md).
  - Transparent, always-on-top `MascotWindow` with dynamic click-through, multi-monitor drag & DPI clamping, and configurable `autoOpenOnArtifact`.
- **`ArtifactPanel` & `ThumbnailBoard`**:
  - Renders sanitized `markdown`, `mermaid` (`securityLevel: 'strict'`), updatable `progress`, interactive `menu` choices, and generated `image` artifacts served via a traversal-safe `app-asset://` protocol.
  - Persistent `Note` and `Record` (`kv` and `table`) CRUD (voice + UI).
  - Numbered YouTube `ThumbnailBoard` (`#1`, `#2`, ...) with `ThumbnailVersion` history, revert, clipboard copy, and PNG export.
- **Personalities & Web Search**:
  - 5 built-in read-only `Personality` presets plus custom Markdown files in `data/personalities/<slug>.md`, composed in 3 layers so custom styles never weaken tool or safety rules.
  - Unified `web_search` tool supporting **Exa**, **Brave Search**, or **Disabled**, switchable at runtime.
- **Opt-in `ComputerUseMode` (Windows)**:
  - Disabled by default; backed by a persistent PowerShell + .NET (`UIAutomationClient`, `SendInput`) worker over JSON-lines — see [ADR-0003](docs/adr/0003-persistent-powershell-dotnet-computer-use-worker.md).
  - DPI-aware multi-monitor screen capture (max 1280 px) mapped to virtual desktop coordinates (`0..65535`).
  - 3-level risk guard: Level 1 direct actions, Level 2 `ConfirmationRequest` (click or voice *"confirmar"* / *"cancelar"*), `Ctrl+Alt+Del` permanently blocked, `ElevatedWindowBlock` (`ELEVATED_WINDOW_BLOCKED`) for Admin/UAC windows, and global `KillSwitch` (`Shift+Esc` or UI button).
- **`EnvironmentDiagnostic`**:
  - Built-in Settings check for microphone permissions, UAC/UIPI elevation status, global hotkey engine, Computer-Use worker ping test, and `.env.local` key status with hot reload.

## Architecture & Domain Docs

- Domain vocabulary: [GLOSSARY.md](GLOSSARY.md)
- Architecture Decision Records: [docs/adr/](docs/adr)
- MVP specification: [.scratch/astrogildo-mvp/spec.md](.scratch/astrogildo-mvp/spec.md)

## Prerequisites

- **OS:** Windows 10 or Windows 11 (x64)
- **Node.js:** v20+ (tested with Node.js v22 LTS)
- **PowerShell:** Windows PowerShell 5.1+ (built into Windows, required for `ComputerUseMode`)

## Local Setup

1. **Clone and install dependencies:**

   ```powershell
   git clone https://github.com/ebdonato/astrogildo.git
   cd astrogildo
   npm install
   ```

   > **Windows PowerShell tip:** If PowerShell's execution policy blocks `npm.ps1`, run `npm.cmd` instead of `npm` (e.g., `npm.cmd install`, `npm.cmd run dev`).

2. **Configure API keys (optional at startup):**

   Create a `.env.local` file in the repository root (already gitignored). The app starts normally even without any keys; you can also add or update keys later and click **Reload `.env.local`** in Settings → `EnvironmentDiagnostic`.

   ```dotenv
   OPENAI_API_KEY=sk-...
   GEMINI_API_KEY=AIza...
   EXA_API_KEY=...
   BRAVE_API_KEY=...

   # Optional model overrides
   # OPENAI_REALTIME_MODEL=gpt-4o-realtime-preview
   # OPENAI_IMAGE_MODEL=gpt-image-1
   # GEMINI_LIVE_MODEL=gemini-2.0-flash-exp
   # GEMINI_IMAGE_MODEL=imagen-3.0-generate-002
   ```

   > All API keys are read exclusively by the Electron Main process and are never exposed to the Renderer.

## Running Locally

- **Development mode** (Vite dev server + Electron):

  ```powershell
  npm run dev
  ```

- **Production build** (Renderer + Electron Main/Preload):

  ```powershell
  npm run build
  ```

- **Typecheck & Unit/Integration Tests** (Vitest):

  ```powershell
  npm run typecheck
  npm test
  ```

## Default Global Shortcuts

| Action | Default Shortcut | Notes |
| :--- | :--- | :--- |
| Push-to-Talk (`VoiceInputMode`) | `F9` | Reconfigurable in Settings; requires `uiohook-napi` |
| Toggle Voice (`VoiceInputMode`) | `Ctrl+Shift+Space` | Reconfigurable in Settings; falls back to `globalShortcut` |
| `KillSwitch` (`ComputerUseMode`) | `Shift+Esc` | Aborts active action and disables `ComputerUseMode` |

## Local Persistence (`data/`)

All user data is stored locally in `data/` (gitignored) using atomic JSON writes:

- `data/settings.json` — Provider selections, model overrides, hotkeys, `sessionRetentionCount`, mascot position
- `data/sessions/` & `data/artifacts/` — Session history and artifacts (retention defaults to the 50 most recent sessions)
- `data/notes/`, `data/records/`, `data/thumbnails/`, `data/personalities/` — Preserved indefinitely across session retention
