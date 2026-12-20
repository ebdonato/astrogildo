# 08: Geração/Edição de Imagens (OpenAI & Gemini), app-asset:// e ThumbnailBoard

**What to build:** Entregar geração e edição iterativa de imagens com provedor selecionável (OpenAI ou Gemini), protocolo customizado seguro `app-asset://` restrito ao diretório local de dados, renderização de `Artifact` tipo `image` e a aba **YouTube `ThumbnailBoard`** com cards numerados (`#1`, `#2`, ...) e histórico de `ThumbnailVersion`.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** resolved

- [x] Protocolo `app-asset://` serve imagens locais ao Renderer com validação estrita contra *path traversal* (rejeitando qualquer caminho fora do diretório de dados).
- [x] Usuário pode gerar e editar imagens escolhendo OpenAI ou Gemini nas Configurações, com IDs de modelo sobrescrevíveis.
- [x] `ThumbnailBoard` persiste cards numerados sequencialmente (`#1`, `#2`, ...), cada qual mantendo prompt, imagem atual e pilha de `ThumbnailVersion`.
- [x] Comandos de voz e ações na UI permitem iterar uma thumbnail por número (ex.: editar `#2`), reverter para uma `ThumbnailVersion` anterior, copiar para a área de transferência e exportar PNG.
- [x] Testes validam proteção contra *path traversal* no protocolo, persistência/versionamento do `ThumbnailBoard` e adaptadores de imagem com mocks.

## Comments

- Merged `ticket/08-images-thumbnails` into `feat/astrogildo-mvp` at commit `ef8d74b364331529ac7f85c0787b17c842adb11b` (`ef8d74b`).
- Verification: `npm.cmd run typecheck` passed, `npm.cmd test` passed (28 test files, 126 tests), `npm.cmd run build` passed.
- Key files merged: `electron/security/AssetProtocol.ts`, `electron/providers/ImageProvider.ts`, `electron/store/ThumbnailBoardStore.ts`, `electron/store/ArtifactStore.ts`, `electron/tools/ToolRouter.ts`, `electron/ipc/registerIpcHandlers.ts`, `electron/ipc/schemas.ts`, `electron/main.ts`, `electron/preload.ts`, `src/components/ArtifactPanel/ImageArtifactView.tsx`, `src/components/ArtifactPanel/ThumbnailBoardView.tsx`, `src/components/ArtifactPanel/assetUrl.ts`, `src/components/ArtifactPanel/ArtifactPanel.tsx`, `src/App.tsx`, `src/styles.css`, and tests (`tests/assetProtocol.test.ts`, `tests/imageProvider.test.ts`, `tests/thumbnailBoardStore.test.ts`, `tests/toolRouter.test.ts`, `tests/ipcValidation.test.ts`).
