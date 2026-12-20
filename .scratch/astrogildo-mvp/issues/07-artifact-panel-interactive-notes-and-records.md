# 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**What to build:** Entregar o roteamento de *tool calling* no processo principal e o `ArtifactPanel` na `MainWindow` com as visões **Artefatos da Sessão** e **Notas & Registros**, renderizando `markdown` sanitizado, `mermaid` em modo estrito, `progress`, `menu` interativo retroalimentando a `Session`, e CRUD persistente (por voz e manual) de `Note` e `Record`.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** resolved

- [x] `AvatarState` transiciona para `working` durante execução de *tools* e retorna ao estado adequado ao concluir.
- [x] `ArtifactPanel` renderiza artefatos `markdown` (sanitizados contra HTML executável), `mermaid` (`securityLevel: 'strict'`), `progress` (atualizável por ID) e `menu` interativo.
- [x] Clicar em uma opção de um `menu` interativo envia a escolha de volta à `Session` ativa para continuidade do atendimento.
- [x] `Note` e `Record` são persistidos localmente fora da retenção de sessões e podem ser criados/editados/excluídos tanto por voz quanto manualmente na UI.
- [x] Testes cobrem o roteamento de *tools*, sanitização de conteúdo e persistência de `Note` e `Record`.

## Comments

- **Merge commit:** `86e72885851fb790a5e18a349633d91be3d9b2c3` (`ticket/07-artifact-panel` -> `feat/astrogildo-mvp`)
- **Verification:** `npm.cmd install` (+71 packages), `npm.cmd test` (19 test files, 79 tests passed), `npm.cmd run typecheck` (passed), `npm.cmd run build` (Vite + Electron build passed).
- **Key files merged:**
  - `electron/tools/ToolRouter.ts`, `electron/store/ArtifactStore.ts`, `electron/store/NotesRecordsStore.ts`
  - `electron/realtime/RealtimeOrchestrator.ts`, `electron/realtime/OpenAIRealtimeAdapter.ts`, `electron/realtime/RealtimeAdapter.ts`
  - `electron/ipc/schemas.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/preload.ts`, `electron/main.ts`
  - `src/components/ArtifactPanel/*`, `src/App.tsx`, `src/styles.css`
  - `tests/toolRouter.test.ts`, `tests/artifactStore.test.ts`, `tests/notesRecordsStore.test.ts`, `tests/artifactSanitization.test.ts`, `tests/ipcValidation.test.ts`, `tests/realtimeOrchestrator.test.ts`
