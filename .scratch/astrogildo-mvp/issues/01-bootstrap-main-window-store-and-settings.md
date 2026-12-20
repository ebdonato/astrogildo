# 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**What to build:** Entregar o aplicativo desktop Windows (Electron + React + Vite + TypeScript) abrindo a `MainWindow` em tema escuro com avatar em estado `idle`, configurações persistidas localmente com escrita atômica e leitura segura de `.env.local` apenas no processo principal, exibindo apenas o status booleano das chaves na tela de Configurações sem quebrar quando estiverem ausentes. Incluir validação estrita de IPC e base de testes Vitest executando.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] `MainWindow` abre no Windows com `contextIsolation`, `sandbox`, `nodeIntegration` desativado e CSP restritiva.
- [x] Configurações (provedores selecionados, modelos sobrescritos, atalhos e preferência de auto-abertura) são lidas e persistidas localmente de forma atômica entre reinicializações.
- [x] Chaves de `.env.local` são lidas apenas no processo principal; a UI recebe apenas o status booleano (`configured: true/false`) e abre normalmente sem nenhuma chave configurada.
- [x] Todo canal IPC exposto é validado por schema estrito, rejeitando payloads inválidos.
- [x] Suite de testes Vitest executa e valida persistência atômica e validação de IPC.

## Comments

Merged branch `ticket/01-bootstrap` into `feat/astrogildo-mvp` at commit `e2bfebbd57f3385f12a580ab794a0607be2d0be6`.

- **Verification:**
  - `npm.cmd test`: 4 test files passed, 14 tests passed (`securityConfig.test.ts`, `secretsManager.test.ts`, `localStore.test.ts`, `ipcValidation.test.ts`)
  - `npm.cmd run typecheck`: passed (`tsc --noEmit`)
  - `npm.cmd run build`: passed (`vite build && node scripts/build-electron.mjs`)
- **Key files merged:**
  - `electron/main.ts`, `electron/preload.ts`, `electron/security/windowConfig.ts`, `electron/security/csp.ts`
  - `electron/store/LocalStore.ts`, `electron/store/SecretsManager.ts`, `electron/store/settingsSchema.ts`
  - `electron/ipc/registerIpcHandlers.ts`, `electron/ipc/schemas.ts`
  - `src/App.tsx`, `src/components/Avatar/Avatar.tsx`, `src/components/Settings/SettingsModal.tsx`
  - `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `scripts/build-electron.mjs`, `scripts/dev.mjs`
