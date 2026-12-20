# 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**What to build:** Entregar a primeira `Session` ponta a ponta de voz e texto usando proxy WebSocket no processo principal para a OpenAI Realtime API (ADR-0002), com captura de áudio PCM16 24kHz com cancelamento de eco, playback cancelável para *barge-in*, entrada de texto opcional na `MainWindow`, histórico local com retenção das 50 sessões mais recentes e avatar SVG/Canvas 2D reagindo a `AvatarState` e RMS.

**Blocked by:** 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**Status:** resolved

- [x] Usuário inicia e encerra uma `Session` de voz com a OpenAI Realtime via proxy WebSocket no processo principal, sem expor chaves nem tráfego externo no Renderer.
- [x] Áudio de entrada (PCM16 24kHz mono) flui por canal dedicado de baixa latência e o áudio de saída é reproduzido em 24kHz com interrupção imediata no *barge-in*.
- [x] Campo de texto opcional na `MainWindow` envia mensagens na mesma `Session` e registra histórico unificado.
- [x] Avatar reage suavemente aos estados `idle`, `listening`, `thinking`, `speaking`, `working` e `error`, modulando visualmente pelo nível RMS.
- [x] Sessões são salvas localmente com retenção automática configurável (padrão: 50 mais recentes), validada por testes automatizados com mocks de WebSocket.

## Comments

- Merged `ticket/03-realtime-openai` into `feat/astrogildo-mvp` at commit `3a81b5c32391cb6959a89645aefa4feb7b2d26fc`.
- Verification on `feat/astrogildo-mvp`:
  - `npm.cmd install`: passed (`ws` and `@types/ws` installed).
  - `npm.cmd test`: 9 test files passed, 38 tests passed.
  - `npm.cmd run typecheck`: passed (`tsc --noEmit`).
  - `npm.cmd run build`: passed (`vite build && node scripts/build-electron.mjs`).
- Key files merged:
  - `electron/realtime/OpenAIRealtimeAdapter.ts`, `electron/realtime/RealtimeOrchestrator.ts`
  - `electron/store/SessionStore.ts`
  - `electron/ipc/registerIpcHandlers.ts`, `electron/ipc/schemas.ts`, `electron/main.ts`, `electron/preload.ts`
  - `src/audio/AudioEngine.ts`, `src/audio/pcmUtils.ts`, `public/worklets/capture-processor.js`, `public/worklets/playback-processor.js`
  - `src/App.tsx`, `src/components/Avatar/Avatar.tsx`, `src/styles.css`
  - `tests/openAIRealtimeAdapter.test.ts`, `tests/realtimeOrchestrator.test.ts`, `tests/sessionStore.test.ts`, `tests/audioPcmUtils.test.ts`, `tests/ipcValidation.test.ts`
