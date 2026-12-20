# 09: Busca na Web Unificada (Exa / Brave / Desativada)

**What to build:** Entregar a ferramenta unificada de busca na web durante a `Session`, permitindo alternar em runtime entre **Exa**, **Brave Search** ou **Desativada** nas Configurações, com retorno padronizado e orientação amigável quando nenhuma chave estiver configurada.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** resolved

- [x] Ferramenta de busca web retorna formato padronizado (`title`, `url`, `snippet`, `publishedAt?`) independente de o provedor ativo ser Exa ou Brave.
- [x] Alternar entre `exa`, `brave` e `disabled` nas Configurações surte efeito imediato nas próximas chamadas sem reiniciar a `Session`.
- [x] Quando desativada ou sem chave válida, a ferramenta retorna mensagem estruturada orientando a configuração sem lançar erro fatal nem quebrar a UI.
- [x] Testes com mocks validam normalização de respostas Exa/Brave e degradação graciosa sem chave.

## Comments

- **Merge commit:** `23ccd0c66555035e252d0d12197a096e02cceca8` (`ticket/09-web-search` -> `feat/astrogildo-mvp`)
- **Verification:** `npm.cmd test` (20 test files, 86 tests passed), `npm.cmd run typecheck` (passed), `npm.cmd run build` (passed).
- **Key files merged:** `electron/providers/WebSearchProvider.ts`, `electron/tools/ToolRouter.ts`, `electron/main.ts`, `tests/webSearchProvider.test.ts`, `tests/toolRouter.test.ts`.
