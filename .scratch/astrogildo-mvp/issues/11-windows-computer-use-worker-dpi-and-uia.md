# 11: ComputerUseMode no Windows: Worker PowerShell/.NET, DPI-Aware e UIA

**What to build:** Entregar o `ComputerUseMode` bloqueado por padrão (opt-in explícito com indicador visual constante), respaldado pelo worker persistente em PowerShell + .NET via JSON-lines (ADR-0003), captura de tela multi-monitor com mapeamento centralizado DPI-aware (máx. 1280px → tela virtual física), inspeção via Windows UI Automation e execução direta das ações de Nível 1 (`screenshot`, `inspect_ui`, `type_text`, `press_enter`, `scroll`, `click`/`double_click` comum).

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** resolved

- [x] `ComputerUseMode` inicia sempre desativado ao abrir o app; ativá-lo exibe indicador visual permanente e inicia o worker persistente sob demanda.
- [x] Captura de tela redimensiona para no máximo 1280px no maior lado e converte coordenadas do modelo com precisão para a tela virtual física considerando escala DPI e múltiplos monitores.
- [x] Ações de Nível 1 (`screenshot`, `inspect_ui`, `type_text`, `press_enter`, `scroll`, `click`/`double_click` em elementos comuns) executam sem confirmação extra, sem cold start por comando.
- [x] Protocolo JSON-lines trata timeouts e reinicia o worker de forma controlada em caso de queda.
- [x] Botão "Testar Worker" no `EnvironmentDiagnostic` executa validação real de PowerShell/.NET e UIA; testes unitários cobrem mapeamento DPI e parser do protocolo.

## Comments

- Merged `ticket/11-computer-use-worker` into `feat/astrogildo-mvp` at commit `c2a6b242ec18f3836d07b22558541d73ed02f91a` (adapted `computerUseBridge.onStateChange` and `computerUseActive` in `electron/main.ts` to integrate with `WindowManager`).
- Verification: `npm.cmd test` passed (25 test files, 114 tests), `npm.cmd run typecheck` passed (`tsc --noEmit`), and `npm.cmd run build` passed (Vite + Electron build).
- Key files merged: `electron/windows/ComputerUseBridge.ts`, `electron/windows/computer-use-worker.ps1`, `electron/windows/coordinateMapper.ts`, `electron/windows/screenCapture.ts`, `electron/tools/ToolRouter.ts`, `electron/ipc/schemas.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/preload.ts`, `electron/main.ts`, `scripts/build-electron.mjs`, `src/App.tsx`, `src/components/Settings/EnvironmentDiagnosticPanel.tsx`, `src/components/Settings/SettingsModal.tsx`, `tests/computerUseBridge.test.ts`, `tests/coordinateMapper.test.ts`, `tests/ipcValidation.test.ts`, `tests/toolRouter.test.ts`.
