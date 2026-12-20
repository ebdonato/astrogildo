# 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**What to build:** Entregar o aplicativo desktop Windows (Electron + React + Vite + TypeScript) abrindo a `MainWindow` em tema escuro com avatar em estado `idle`, configurações persistidas localmente com escrita atômica e leitura segura de `.env.local` apenas no processo principal, exibindo apenas o status booleano das chaves na tela de Configurações sem quebrar quando estiverem ausentes. Incluir validação estrita de IPC e base de testes Vitest executando.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `MainWindow` abre no Windows com `contextIsolation`, `sandbox`, `nodeIntegration` desativado e CSP restritiva.
- [ ] Configurações (provedores selecionados, modelos sobrescritos, atalhos e preferência de auto-abertura) são lidas e persistidas localmente de forma atômica entre reinicializações.
- [ ] Chaves de `.env.local` são lidas apenas no processo principal; a UI recebe apenas o status booleano (`configured: true/false`) e abre normalmente sem nenhuma chave configurada.
- [ ] Todo canal IPC exposto é validado por schema estrito, rejeitando payloads inválidos.
- [ ] Suite de testes Vitest executa e valida persistência atômica e validação de IPC.
