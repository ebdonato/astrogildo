# 06: Sistema de Personality (Presets + Markdown Customizado em Runtime)

**What to build:** Permitir escolher a `Personality` do assistente entre 5 presets embutidos (*Equilibrado*, *Rabugento*, *Preguiçoso*, *Super Otimista*, *Sarcástico*) ou criar/editar/excluir arquivos Markdown customizados persistidos localmente, aplicando mudanças imediatamente na `Session` ativa sem jamais enfraquecer regras de segurança ou *tool calling*.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** ready-for-agent

- [ ] Presets embutidos ficam disponíveis como somente leitura e selecionáveis na UI de Configurações.
- [ ] Usuário pode criar, editar e excluir personalidades customizadas em Markdown pela UI ou adicionando arquivos `.md` diretamente na pasta local de personalidades.
- [ ] O prompt de sistema é composto em camadas no processo principal (`Regras Base Imutáveis + Bloco de Personalidade + Contexto da Sessão`), impedindo que um Markdown customizado desabilite travas de segurança ou quebre o contrato de ferramentas.
- [ ] Trocar a `Personality` ou salvar edições no `.md` ativo durante uma `Session` aplica o novo estilo imediatamente (`session.update` na OpenAI; reconexão preservando contexto no Gemini).
- [ ] Personalidades customizadas nunca são removidas pela política de retenção de sessões; testes validam a composição em camadas e o CRUD de `.md`.
