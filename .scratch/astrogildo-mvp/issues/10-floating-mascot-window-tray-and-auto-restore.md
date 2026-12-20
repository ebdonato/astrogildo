# 10: MascotWindow Flutuante, System Tray e Auto-Restauração

**What to build:** Entregar a `MascotWindow` independente (ADR-0001) — compacta, transparente, sem bordas e *always-on-top* — sincronizada com o processo principal, com *click-through* dinâmico, arrasto multi-monitor com persistência e *clamp* de DPI, ícone no System Tray e auto-restauração configurável da `MainWindow` ao gerar artefatos relevantes.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** resolved

- [x] Minimizar ou clicar em fechar (`X`) na `MainWindow` oculta a janela principal mantendo a `Session` ativa e exibe a `MascotWindow` com o mesmo avatar e `AvatarState`.
- [x] Regiões transparentes da `MascotWindow` permitem *click-through* para aplicativos abaixo, capturando mouse apenas sobre o mascote e seus mini-controles.
- [x] Mascote pode ser arrastado entre múltiplos monitores; posição e monitor são salvos e ajustados por *clamp* seguro se o monitor for desconectado ou mudar de escala DPI.
- [x] System Tray oferece ações rápidas (Abrir, Modo Mascote, Mutar, Sair) e um clique no mascote restaura a `MainWindow`.
- [x] Auto-restauração (configurável, ligada por padrão) reabre a `MainWindow` ao gerar artefatos ricos, mas nunca abre para artefatos do tipo `progress`.

## Comments

- **Merged:** `ticket/10-mascot-tray` -> `feat/astrogildo-mvp` (`1d8f4aee88fad370ca1547e1219a434ce3f6f2df`)
- **Verification:** `npm.cmd test` (23 test files, 101 tests passed), `npm.cmd run typecheck` (passed), `npm.cmd run build` (passed).
- **Key files merged:** `electron/windows/WindowManager.ts`, `electron/windows/TrayManager.ts`, `electron/windows/displayClamp.ts`, `electron/windows/autoRestorePolicy.ts`, `electron/main.ts`, `electron/preload.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/ipc/schemas.ts`, `mascot.html`, `src/mascot.tsx`, `src/components/Mascot/MascotApp.tsx`, `src/App.tsx`, `vite.config.ts`, and unit tests (`tests/windowManager.test.ts`, `tests/displayClamp.test.ts`, `tests/autoRestorePolicy.test.ts`, `tests/ipcValidation.test.ts`).
