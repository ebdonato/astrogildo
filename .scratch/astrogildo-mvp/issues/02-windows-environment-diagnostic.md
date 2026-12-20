# 02: EnvironmentDiagnostic de Permissões e Ambiente no Windows

**What to build:** Entregar o painel de `EnvironmentDiagnostic` acessível nas Configurações (e em alerta guiado quando houver pendência crítica), permitindo ao usuário verificar microfone, privilégios UAC/UIPI, status de chaves `.env.local` com recarga a quente, além de exibir slots de status para atalho global e worker de automação.

**Blocked by:** 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**Status:** resolved

- [x] Verifica disponibilidade/permissão de microfone e oferece botão que abre diretamente as Configurações de Privacidade do Microfone no Windows (`ms-settings:privacy-microphone`).
- [x] Detecta e exibe se o app está rodando como Usuário Padrão ou Administrador, explicando o impacto de UIPI sobre janelas elevadas.
- [x] Lista o status booleano de cada chave esperada (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `EXA_API_KEY`, `BRAVE_API_KEY`) e permite recarregar `.env.local` sem reiniciar o aplicativo.
- [x] Exibe slots claros de status para o hook global de teclado e para o teste do worker de `ComputerUseMode`.
- [x] Testes cobrem o agregador de diagnósticos e a recarga de credenciais sem exposição de segredos.

## Comments

- Merged `ticket/02-diagnostics` into `feat/astrogildo-mvp` at commit `b54d0902c6bf1e389d6d3eeaab6ab084002d8ace`.
- Verification passed after merge: `npm.cmd test` (5 files, 24 tests passed), `npm.cmd run typecheck` (`tsc --noEmit` passed), `npm.cmd run build` (`vite build && node scripts/build-electron.mjs` passed).
- Key files merged: `electron/diagnostics/DiagnosticsService.ts`, `electron/diagnostics/uacDetector.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/ipc/schemas.ts`, `electron/main.ts`, `electron/preload.ts`, `src/components/Settings/EnvironmentDiagnosticPanel.tsx`, `src/components/Settings/SettingsModal.tsx`, `src/App.tsx`, `src/styles.css`, `tests/diagnosticsService.test.ts`, `tests/ipcValidation.test.ts`.
