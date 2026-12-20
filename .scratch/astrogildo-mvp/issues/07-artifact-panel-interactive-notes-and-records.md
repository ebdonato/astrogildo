# 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**What to build:** Entregar o roteamento de *tool calling* no processo principal e o `ArtifactPanel` na `MainWindow` com as visões **Artefatos da Sessão** e **Notas & Registros**, renderizando `markdown` sanitizado, `mermaid` em modo estrito, `progress`, `menu` interativo retroalimentando a `Session`, e CRUD persistente (por voz e manual) de `Note` e `Record`.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** ready-for-agent

- [ ] `AvatarState` transiciona para `working` durante execução de *tools* e retorna ao estado adequado ao concluir.
- [ ] `ArtifactPanel` renderiza artefatos `markdown` (sanitizados contra HTML executável), `mermaid` (`securityLevel: 'strict'`), `progress` (atualizável por ID) e `menu` interativo.
- [ ] Clicar em uma opção de um `menu` interativo envia a escolha de volta à `Session` ativa para continuidade do atendimento.
- [ ] `Note` e `Record` são persistidos localmente fora da retenção de sessões e podem ser criados/editados/excluídos tanto por voz quanto manualmente na UI.
- [ ] Testes cobrem o roteamento de *tools*, sanitização de conteúdo e persistência de `Note` e `Record`.
