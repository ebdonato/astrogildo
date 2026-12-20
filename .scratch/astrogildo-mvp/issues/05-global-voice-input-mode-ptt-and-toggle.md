# 05: VoiceInputMode Global: Push-to-Talk (uiohook-napi) e Toggle

**What to build:** Entregar controle global de `VoiceInputMode` no Windows funcionando mesmo sem foco na janela: modo `Push-to-Talk` (`F9` padrão) com captura de pressionar/soltar via `uiohook-napi` e modo `Toggle` (`Ctrl+Shift+Space` padrão), ambos reconfiguráveis na UI, integrados ao VAD dos provedores e com fallback automático para `globalShortcut`.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** resolved

- [x] Em modo `Push-to-Talk`, o server VAD do provedor fica desabilitado; o áudio só transmite enquanto o atalho está pressionado e, ao soltar, aplica *tail* de 250ms antes de enviar o sinal explícito de fim de turno (OpenAI e Gemini).
- [x] Em modo `Toggle`, o server VAD permanece habilitado com suporte a *barge-in* e o atalho alterna ativação/mute rapidamente.
- [x] Atalhos padrão (`F9` e `Ctrl+Shift+Space`, compatíveis com ABNT2) funcionam globalmente fora de foco e podem ser reconfigurados nas Configurações.
- [x] Em caso de falha na inicialização do hook nativo, o sistema degrada automaticamente para `globalShortcut` (modo `Toggle`) e reporta o estado no `EnvironmentDiagnostic`.
- [x] Testes cobrem a máquina de estados do *Push-to-Talk* (incluindo *tail* de 250ms) e a lógica de fallback.

## Comments

- **Merge commit:** `2800bbf0c6441b1391fdc2d6f8aafcdfa44c79aa` (`ticket/05-hotkeys-ptt` -> `feat/astrogildo-mvp`)
- **Verification:** `npm.cmd install` succeeded; `npm.cmd test` passed (11 test files, 47 tests passed); `npm.cmd run typecheck` (`tsc --noEmit`) passed; `npm.cmd run build` (`vite build && node scripts/build-electron.mjs`) passed.
- **Key files merged:** `electron/hotkeys/HotkeyManager.ts`, `electron/hotkeys/PushToTalkStateMachine.ts`, `electron/realtime/RealtimeOrchestrator.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/main.ts`, `scripts/build-electron.mjs`, `src/App.tsx`, `src/components/Settings/SettingsModal.tsx`, `tests/hotkeyManager.test.ts`, `tests/pushToTalkStateMachine.test.ts`, `tests/realtimeOrchestrator.test.ts`, `package.json`, `package-lock.json`.
