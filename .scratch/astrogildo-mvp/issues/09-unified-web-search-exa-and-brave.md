# 09: Busca na Web Unificada (Exa / Brave / Desativada)

**What to build:** Entregar a ferramenta unificada de busca na web durante a `Session`, permitindo alternar em runtime entre **Exa**, **Brave Search** ou **Desativada** nas Configurações, com retorno padronizado e orientação amigável quando nenhuma chave estiver configurada.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** ready-for-agent

- [ ] Ferramenta de busca web retorna formato padronizado (`title`, `url`, `snippet`, `publishedAt?`) independente de o provedor ativo ser Exa ou Brave.
- [ ] Alternar entre `exa`, `brave` e `disabled` nas Configurações surte efeito imediato nas próximas chamadas sem reiniciar a `Session`.
- [ ] Quando desativada ou sem chave válida, a ferramenta retorna mensagem estruturada orientando a configuração sem lançar erro fatal nem quebrar a UI.
- [ ] Testes com mocks validam normalização de respostas Exa/Brave e degradação graciosa sem chave.
