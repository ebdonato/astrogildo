# 12: Segurança do ComputerUseMode: ConfirmationRequest, ElevatedWindowBlock e KillSwitch

**What to build:** Entregar a camada completa de proteção do `ComputerUseMode`: `ConfirmationRequest` para ações sensíveis de Nível 2 (na `MainWindow` ou em popover compacto na `MascotWindow`, aceitando clique ou voz), `open_app` seguro sem shell injection, bloqueio preventivo `ElevatedWindowBlock` para janelas Admin/UAC, supressão de auto-restauração durante automação ativa e `KillSwitch` global (`Shift+Esc`).

**Blocked by:** 05: VoiceInputMode Global: Push-to-Talk (uiohook-napi) e Toggle, 10: MascotWindow Flutuante, System Tray e Auto-Restauração, 11: ComputerUseMode no Windows: Worker PowerShell/.NET, DPI-Aware e UIA

**Status:** resolved

- [x] Ações de Nível 2 (`open_app` sem `cmd /c` ou shell livre, atalhos destrutivos/sistema como `Alt+F4`, `Ctrl+W`, `Delete`, `Win+R`, e cliques em controles UIA com rótulos sensíveis) pausam e exibem `ConfirmationRequest` aceitando aprovação/cancelamento por clique ou voz (*"confirmar"* / *"cancelar"*); `Ctrl+Alt+Del` permanece bloqueado.
- [x] Quando minimizado no modo mascote, o `ConfirmationRequest` aparece em popover compacto ancorado à `MascotWindow` e artefatos gerados durante automação exibem apenas badge discreto sem roubar foco da tela controlada.
- [x] Antes de enviar input, o worker verifica se a janela alvo roda elevada (UAC/Admin); se sim, bloqueia preventivamente com `ELEVATED_WINDOW_BLOCKED` e exibe aviso guiado na UI sem tentar auto-elevação silenciosa.
- [x] Acionar o `KillSwitch` (`Shift+Esc` global ou botão vermelho dedicado) aborta imediatamente a ação em curso, cancela confirmações pendentes e desativa o `ComputerUseMode`.
- [x] Testes cobrem classificação de risco (Níveis 1/2/3), fluxo de aprovação/cancelamento, bloqueio `ELEVATED_WINDOW_BLOCKED` e disparo do `KillSwitch`.

## Comments

- Merged `ticket/12-computer-use-safety` into `feat/astrogildo-mvp` at commit `fdf0b527d647fca890975535b599c9f7398e3bba`.
- Verification after merge: `npm.cmd test` (31 files, 137 tests passed), `npm.cmd run typecheck` (passed), and `npm.cmd run build` (passed).
- Key files merged: `electron/windows/riskClassifier.ts`, `electron/windows/ComputerUseBridge.ts`, `electron/windows/computer-use-worker.ps1`, `electron/tools/ToolRouter.ts`, `electron/realtime/RealtimeOrchestrator.ts`, `electron/main.ts`, `electron/preload.ts`, `electron/ipc/schemas.ts`, `electron/ipc/registerIpcHandlers.ts`, `src/components/ComputerUse/ConfirmationCard.tsx`, `src/components/Mascot/MascotApp.tsx`, `src/App.tsx`, `src/styles.css`, and tests (`tests/riskClassifier.test.ts`, `tests/computerUseSafety.test.ts`, `tests/computerUseVoiceAndIpc.test.ts`).
