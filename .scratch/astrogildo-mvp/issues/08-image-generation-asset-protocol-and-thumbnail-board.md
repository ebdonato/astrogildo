# 08: Geração/Edição de Imagens (OpenAI & Gemini), app-asset:// e ThumbnailBoard

**What to build:** Entregar geração e edição iterativa de imagens com provedor selecionável (OpenAI ou Gemini), protocolo customizado seguro `app-asset://` restrito ao diretório local de dados, renderização de `Artifact` tipo `image` e a aba **YouTube `ThumbnailBoard`** com cards numerados (`#1`, `#2`, ...) e histórico de `ThumbnailVersion`.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** ready-for-agent

- [ ] Protocolo `app-asset://` serve imagens locais ao Renderer com validação estrita contra *path traversal* (rejeitando qualquer caminho fora do diretório de dados).
- [ ] Usuário pode gerar e editar imagens escolhendo OpenAI ou Gemini nas Configurações, com IDs de modelo sobrescrevíveis.
- [ ] `ThumbnailBoard` persiste cards numerados sequencialmente (`#1`, `#2`, ...), cada qual mantendo prompt, imagem atual e pilha de `ThumbnailVersion`.
- [ ] Comandos de voz e ações na UI permitem iterar uma thumbnail por número (ex.: editar `#2`), reverter para uma `ThumbnailVersion` anterior, copiar para a área de transferência e exportar PNG.
- [ ] Testes validam proteção contra *path traversal* no protocolo, persistência/versionamento do `ThumbnailBoard` e adaptadores de imagem com mocks.
