# Especificação Técnica — Astrogildo MVP

> **Referências de domínio e arquitetura:**
> - Vocabulário oficial: [`GLOSSARY.md`](../../GLOSSARY.md)
> - ADRs: [`0001-dual-window-mascot-architecture.md`](../../docs/adr/0001-dual-window-mascot-architecture.md), [`0002-main-process-realtime-websocket-proxy.md`](../../docs/adr/0002-main-process-realtime-websocket-proxy.md), [`0003-persistent-powershell-dotnet-computer-use-worker.md`](../../docs/adr/0003-persistent-powershell-dotnet-computer-use-worker.md)

---

## 1. Visão Geral, Escopo e Limites do MVP

O **Astrogildo** é uma aplicação desktop local exclusiva para **Windows 10/11** que oferece um assistente de IA pessoal com voz em tempo real, painel visual de artefatos, geração/edição iterativa de imagens, busca web opcional, controle opcional do sistema operacional (`ComputerUseMode`), modo mascote flutuante (`MascotWindow`) e acionamento global por teclado (*Push-to-Talk* e *Toggle*).

### Stack e Restrições Fundamentais
- **Plataforma-alvo:** Exclusivamente Windows 10/11 (x64).
- **Frontend (`src/`):** React + Vite + TypeScript (tema escuro inspirado no RileyJarvis).
- **Desktop / Backend local (`electron/`):** Electron + Node.js 20+ com TypeScript, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **Gerenciador de pacotes e testes:** `npm` + `Vitest` (testes unitários e de integração).
- **Persistência:** 100% local no diretório `data/` via arquivos JSON com escrita atômica e assets estáticos (sem banco de dados externo ou SQLite).
- **Segurança de credenciais:** Chaves de API lidas exclusivamente no processo Main a partir de `.env.local` (ignorado no Git), nunca enviadas ao Renderer.

### Fora de Escopo no MVP (Pós-MVP)
- Empacotamento e distribuição Windows via `electron-builder` (instalador NSIS e executável portable `.exe`) ficam documentados como etapa pós-MVP; o foco do MVP é execução local estável em `dev` e `build`.
- Suporte a macOS ou Linux.

---

## 2. Arquitetura do Sistema e Estrutura de Diretórios

### Diagrama de Componentes

```mermaid
flowchart TB
  subgraph Renderer["Renderer (Sandbox + ContextIsolation)"]
    MW["MainWindow UI (React)"]
    MASC["MascotWindow UI (React)"]
    AW["AudioWorklet (Capture 24kHz / Playback 24kHz)"]
  end

  Preload["preload.ts (ContextBridge + Zod)"]

  subgraph Main["Electron Main Process (Node.js 20+)"]
    WM["WindowManager + Tray"]
    RO["RealtimeOrchestrator (WS Proxy)"]
    PR["ProviderRegistry (Voice / Image / Search)"]
    TR["ToolRouter"]
    PM["PersonalityManager"]
    HM["HotkeyManager (uiohook-napi / globalShortcut)"]
    CUB["ComputerUseBridge"]
    LS["LocalStore (Atomic JSON + Assets)"]
    DS["DiagnosticsService"]
    AP["AssetProtocol (app-asset://)"]
  end

  PS["ComputerUseWorker (PowerShell + .NET stdin/stdout)"]
  EXT["APIs Externas (OpenAI / Gemini / Exa / Brave)"]

  MW <--> Preload
  MASC <--> Preload
  AW <-->|"MessageChannelMain (PCM16)"| RO
  Preload <-->|"IPC Validado (Zod)"| WM
  Preload <-->|"IPC Validado (Zod)"| RO
  Preload <-->|"IPC Validado (Zod)"| TR
  Preload <-->|"IPC Validado (Zod)"| PM
  Preload <-->|"IPC Validado (Zod)"| CUB
  Preload <-->|"IPC Validado (Zod)"| LS
  Preload <-->|"IPC Validado (Zod)"| DS
  RO <-->|"WebSocket"| EXT
  PR <-->|"HTTPS"| EXT
  TR --> PR
  TR --> LS
  TR --> CUB
  CUB <-->|"JSON-lines"| PS
  HM --> RO
  HM --> CUB
  WM --> AP
```

### Estrutura de Pastas Prevista

```text
/
├── .env.local                  # Chaves locais (ignorado no Git)
├── package.json
├── vite.config.ts
├── tsconfig.json
├── GLOSSARY.md
├── docs/
│   └── adr/
├── src/                        # Renderer (React + Vite + TS)
│   ├── main.tsx
│   ├── mascot.tsx              # Entry point dedicado do MascotWindow
│   ├── components/
│   │   ├── Avatar/             # Avatar SVG/Canvas 2D compartilhado
│   │   ├── ArtifactPanel/      # Sessão, Notas & Registros, ThumbnailBoard
│   │   ├── ComputerUse/        # Indicador, KillSwitch, ConfirmationRequest
│   │   ├── Settings/           # Provedores, Modelos, Atalhos, Personalidades, Diagnóstico
│   │   └── Mascot/             # Corpo flutuante, mini-controles, popover de confirmação
│   ├── audio/                  # AudioWorklet processors (capture & playback)
│   └── state/
├── electron/                   # Processo Main + Preload
│   ├── main.ts
│   ├── preload.ts
│   ├── ipc/                    # Schemas Zod e handlers
│   ├── windows/                # WindowManager, Tray + ComputerUseWorker (.ps1/.ts)
│   ├── realtime/               # RealtimeOrchestrator + adaptadores OpenAI/Gemini
│   ├── providers/              # Image (OpenAI/Gemini) + Search (Exa/Brave)
│   ├── tools/                  # ToolRouter e executores de tools
│   ├── personalities/          # Presets embutidos + loader de .md
│   ├── hotkeys/                # HotkeyManager (uiohook-napi + fallback)
│   ├── store/                  # LocalStore atômico + retenção
│   ├── diagnostics/            # DiagnosticsService
│   └── security/               # AssetProtocol (app-asset://), CSP, path validation
└── data/                       # Persistência local (ignorado no Git, exceto exemplos se houver)
    ├── settings.json
    ├── sessions/
    ├── artifacts/
    ├── thumbnails/
    ├── notes/
    ├── records/
    └── personalities/
```

---

## 3. Arquitetura de Janelas, Mascote Flutuante e System Tray

Conforme o [ADR-0001](../../docs/adr/0001-dual-window-mascot-architecture.md), o aplicativo opera com duas `BrowserWindow` independentes gerenciadas pelo `WindowManager`:

1. **`MainWindow`**:
   - Janela padrão do Windows (`frame: true`, `transparent: false`), suportando Aero Snap, maximização nativa e múltiplos monitores.
   - Ao clicar no botão fechar (`X`) ou minimizar para o mascote, executa `mainWindow.hide()` em vez de encerrar o processo, preservando a `Session`, o histórico e o pipeline de áudio.
2. **`MascotWindow`**:
   - `frame: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: false`, `hasShadow: false`.
   - Dimensões compactas (ex.: `220x260` lógico) suficientes para o avatar, mini-controles (mutar/falar, restaurar `MainWindow`, badge de artefatos) e popover compacto de `ConfirmationRequest`.
   - ***Click-through* dinâmico:** Por padrão, `mascotWindow.setIgnoreMouseEvents(true, { forward: true })` deixa áreas transparentes clicáveis para o desktop/apps abaixo; quando o cursor entra na hit-box do corpo do mascote ou nos mini-controles/popover, o Renderer notifica o Main via IPC para desabilitar temporariamente `ignoreMouseEvents(false)`.
   - **Arrasto multi-monitor e DPI:** Ao arrastar e soltar a `MascotWindow`, o Main salva `{ x, y, displayId }` em `data/settings.json`. Na inicialização ou em eventos `display-removed` / `display-metrics-changed` do Electron `screen`, o Main aplica *clamp* garantindo que o mascote permaneça dentro da `workArea` de um monitor ativo.
3. **System Tray:**
   - Ícone persistente na área de notificação do Windows com menu de contexto:
     - *Abrir Janela Principal*
     - *Alternar Modo Mascote*
     - *Mutar / Ativar Voz*
     - *Desativar Computer-Use* (visível/habilitado quando ativo)
     - *Sair do Astrogildo* (único caminho padrão junto com o botão nas Configurações para encerrar o processo completamente).
4. **Regra de Auto-Restauração da `MainWindow`:**
   - Controlada pela configuração `autoOpenOnArtifact` (padrão `true`).
   - Quando um `Artifact` visual/estruturado é criado (`markdown`, `menu`, `note`, `mermaid`, `image`, `thumbnail_board`, `record`) enquanto a `MainWindow` está oculta:
     - Se `ComputerUseMode` estiver **inativo** e `autoOpenOnArtifact === true`: restaura e foca a `MainWindow` exibindo o artefato.
     - Se `ComputerUseMode` estiver **ativo**: **não** abre a `MainWindow` (para não roubar o foco da janela controlada); exibe apenas um badge clicável no `MascotWindow`.
   - Artefatos do tipo `progress` **nunca** disparam auto-restauração; refletem-se apenas no `AvatarState` (`working`) e em tooltip/status discreto no mascote.

---

## 4. Voz em Tempo Real, Áudio, Push-to-Talk e Avatar

### Transporte e Pipeline de Áudio ([ADR-0002](../../docs/adr/0002-main-process-realtime-websocket-proxy.md))
- **Captura única no Renderer:** `navigator.mediaDevices.getUserMedia` com `echoCancellation: true`, `noiseSuppression: true` e `autoGainControl: true`, processado em `AudioWorklet` para **PCM16 24kHz mono**.
- **Canal de baixa latência:** O `AudioWorklet` envia chunks PCM16 ao `RealtimeOrchestrator` no Main através de um `MessageChannelMain` dedicado (evitando serialização JSON/Base64 pesada no IPC comum).
- **Adaptação por provedor no Main:**
  - **OpenAI Realtime API:** envia e recebe PCM16 24kHz diretamente via WebSocket.
  - **Gemini Multimodal Live API:** o adaptador no Main realiza downsampling linear leve de 24kHz → 16kHz antes de enviar `realtimeInput.mediaChunks`, e encaminha o áudio de resposta (PCM16 24kHz) diretamente ao Renderer.
- **Playback cancelável (*barge-in*):** O Renderer reproduz o stream 24kHz em um `AudioWorklet` de saída com fila de buffers; ao detectar início de fala do usuário em modo *Toggle* ou sinal de interrupção/cancelamento, a fila de áudio é limpa imediatamente (`clearPlaybackBuffer`).

### Captura Global de Atalhos (`HotkeyManager`)
- **Engine principal:** `uiohook-napi` (hook global Win32 `WH_KEYBOARD_LL`), capturando `keydown` e `keyup` mesmo sem foco na janela (incluindo no modo mascote).
- **Fallback automático:** Se o hook nativo falhar ao inicializar (ex.: bloqueio de segurança ou erro de módulo), o `HotkeyManager` registra automaticamente o atalho de *Toggle* via `globalShortcut` nativo do Electron e sinaliza o modo degradado no `EnvironmentDiagnostic`.
- **Atalhos padrão (compatíveis com teclado PT-BR ABNT2, evitando `Right Alt`/`AltGr`):**
  - `Push-to-Talk`: **`F9`** (reconfigurável na UI)
  - `Toggle` (habilitar/mutar voz): **`Ctrl+Shift+Space`** (reconfigurável na UI)
  - `KillSwitch` do Computer-Use: **`Shift+Esc`** (global)

### Interação Push-to-Talk / Toggle × Server VAD

| Modo (`VoiceInputMode`) | Server VAD do Provedor | Fluxo de Áudio e Fim de Turno |
| :--- | :--- | :--- |
| **`push_to_talk`** | **Desabilitado** | Envia frames PCM16 apenas enquanto a tecla configurada estiver pressionada. Ao detectar `keyup`, mantém a transmissão aberta por um ***tail* de 250ms** (para não cortar a sílaba final) e então envia o sinal explícito de fim de turno: `input_audio_buffer.commit` + `response.create` (OpenAI) ou `clientContent` / `audioStreamEnd` (Gemini). |
| **`toggle`** | **Habilitado** | Microfone permanece aberto continuamente até novo toque no atalho ou mute na UI; o VAD do servidor detecta início/fim de fala e suporta *barge-in* automático. |

### Entrada de Texto e Troca de Provedor em Runtime
- A `MainWindow` inclui um campo de texto opcional integrado à mesma `Session`, permitindo enviar mensagens escritas (ex.: links, prompts longos ou uso em ambiente silencioso) que compartilham o mesmo histórico e `ArtifactPanel`.
- Ao alternar o provedor de voz nas Configurações (`openai` ↔ `gemini`) com uma `Session` ativa, o `RealtimeOrchestrator` encerra o WebSocket atual, abre conexão no novo provedor, injeta um resumo compacto das últimas mensagens/artefatos como contexto inicial e mantém intactos a UI e o `ArtifactPanel`.

### Avatar Animado Compartilhado
- Componente React único em **SVG / Canvas 2D leve** renderizado tanto na `MainWindow` quanto na `MascotWindow`.
- **Máquina de estados (`AvatarState`):**
  - `idle`: respiração suave em repouso.
  - `listening`: anel/pulso reativo ao RMS do microfone.
  - `thinking`: indicador orbital de processamento/aguardando resposta.
  - `speaking`: modulação visual sincronizada ao RMS do áudio de saída.
  - `working`: estado de execução de ferramenta ou `ComputerUseMode`.
  - `error`: destaque âmbar/vermelho discreto com tooltip de erro.

---

## 5. Personalidades (`Personality`)

O usuário pode escolher como o assistente se comporta e responde sem alterar as regras técnicas de ferramentas e segurança.

### Origens de Personalidade
1. **Presets embutidos (somente leitura):**
   - `default` (*Equilibrado*): prestativo, direto e objetivo.
   - `grumpy` (*Rabugento*): resmungão e impaciente, mas sempre resolve o pedido com precisão.
   - `lazy` (*Preguiçoso*): econômico nas palavras, reclama do esforço, mas entrega o resultado completo.
   - `super-optimistic` (*Super Otimista*): entusiasmado, encorajador e energético.
   - `sarcastic` (*Sarcástico*): irônico e bem-humorado sem perder a utilidade.
2. **Personalidades customizadas (`data/personalities/<slug>.md`):**
   - Criadas, editadas ou excluídas pela tela de Configurações (editor Markdown integrado) ou adicionadas/editadas diretamente como arquivos `.md` em `data/personalities/`.
   - O `PersonalityManager` lê o frontmatter opcional (`title`, `description`) ou o primeiro `# Título` do Markdown para exibição na UI.

### Composição em Camadas do Prompt de Sistema
O Main monta o `systemInstruction` final sempre na seguinte ordem:
1. **Camada Base (Imutável):** regras de uso de *tools*, formato de resposta para artefatos, idioma adaptável (padrão PT-BR, acompanhando o idioma falado pelo usuário) e restrições absolutas de segurança do `ComputerUseMode`.
2. **Camada de Personalidade:** conteúdo do preset ou do `.md` selecionado, delimitado claramente como diretriz de tom, estilo e vocabulário.
3. **Camada de Contexto da Sessão:** resumo de contexto em caso de reconexão de provedor ou estado relevante da sessão.

> **Garantia de segurança:** Um Markdown customizado **não pode** sobrescrever ou desabilitar confirmações do `ComputerUseMode`, limites de `ElevatedWindowBlock` ou contratos de *tool calling*.

### Aplicação em Tempo de Execução
- Ao trocar de personalidade ou salvar alterações no `.md` ativo durante uma `Session` conectada:
  - **OpenAI Realtime:** envia `session.update` imediato com as novas `instructions`.
  - **Gemini Live:** executa reconexão transparente preservando o contexto recente da sessão.

---

## 6. Provedores de IA, Imagens e Busca Web

### Seleção Independente nas Configurações
O usuário seleciona independentemente em tempo de execução:
- **Voz em tempo real:** `openai` | `gemini`
- **Geração / Edição de imagens:** `openai` | `gemini`
- **Busca na Web:** `exa` | `brave` | `disabled`

### Registro de Modelos Configuráveis
Os IDs de modelo padrão ficam centralizados no `ProviderRegistry` e podem ser sobrescritos sem recompilação via `data/settings.json` (`models.*`) ou variáveis em `.env.local`:
- `OPENAI_REALTIME_MODEL`
- `OPENAI_IMAGE_MODEL`
- `GEMINI_LIVE_MODEL`
- `GEMINI_IMAGE_MODEL`

### Ferramenta Unificada de Busca Web
- Contrato único exposto ao modelo (`web_search({ query, maxResults? })`), roteado no Main para **Exa** ou **Brave Search**.
- Retorno padronizado:
  ```ts
  type WebSearchResult = {
    title: string;
    url: string;
    snippet: string;
    publishedAt?: string;
  };
  ```
- Se a busca estiver configurada como `disabled` ou sem chave válida no `.env.local`, a *tool* retorna resposta estruturada informando a ausência de configuração (orientando o usuário a configurar no painel de Configurações) sem lançar exceção fatal.

### Startup Gracioso sem Chaves
- O aplicativo deve iniciar normalmente mesmo com `.env.local` vazio ou incompleto.
- O Main expõe ao Renderer apenas o mapa booleano `{ openai: boolean, gemini: boolean, exa: boolean, brave: boolean }` — nunca o conteúdo das chaves.

---

## 7. Artifact Panel e YouTube Thumbnail Board

O `ArtifactPanel` na `MainWindow` organiza-se em **3 visões integradas**:

1. **Artefatos da Sessão:**
   - Renderiza o `Artifact` ativo e permite navegar pelos artefatos gerados na `Session` atual.
   - Tipos suportados:
     - `markdown`: texto estruturado sanitizado.
     - `menu`: lista de opções clicáveis; ao clicar em uma opção, o texto/valor escolhido é enviado de volta à `Session` ativa (voz ou texto) como resposta do usuário.
     - `mermaid`: diagrama renderizado com `securityLevel: 'strict'`.
     - `image`: imagem gerada/editada exibida via `app-asset://`, com ações de download/cópia.
     - `progress`: barra/etapas de progresso (atualizada por ID).
2. **Notas & Registros (`Note` e `Record`):**
   - Persistem entre sessões em `data/notes/` e `data/records/`.
   - Podem ser criados/atualizados pelo assistente via *tools* (`save_note`, `upsert_record`) **e** editados/excluídos manualmente pelo usuário na UI.
3. **YouTube Thumbnail Board (`ThumbnailBoard`):**
   - Quadro persistente em `data/thumbnails/board.json` exibindo cards numerados sequencialmente (`#1`, `#2`, `#3`...).
   - Cada card mantém `number`, `title`, `currentVersionId` e uma lista de `ThumbnailVersion` (`versionId`, `prompt`, `provider`, `assetPath`, `createdAt`).
   - Fluxos suportados por voz e UI:
     - Criar nova thumbnail (`create_thumbnail`) → adiciona próximo número `#N`.
     - Editar thumbnail existente (`edit_thumbnail`, ex.: *"edite a thumbnail #2 deixando o texto maior"*) → gera nova `ThumbnailVersion` baseada na imagem atual do card `#2`.
     - Reverter versão (`revert_thumbnail_version`) → restaura uma versão anterior como `currentVersionId`.
     - Copiar imagem para área de transferência e exportar PNG na UI.

---

## 8. Computer-Use Mode no Windows (`electron/windows/`)

### Princípio de Opt-in e Worker Persistente ([ADR-0003](../../docs/adr/0003-persistent-powershell-dotnet-computer-use-worker.md))
- `ComputerUseMode` inicia **sempre desativado** ao abrir o app.
- Quando ativado pelo usuário, o `ComputerUseBridge` inicia um processo persistente `powershell.exe -NoProfile -ExecutionPolicy Bypass` carregando as APIs .NET necessárias (`UIAutomationClient`, `System.Drawing`, P/Invoke `user32.dll` `SendInput` / `SetProcessDpiAwarenessContext` / `OpenProcessToken`).
- Comunicação síncrona por fila via `stdin`/`stdout` em **JSON-lines**, com timeout por comando e reinício controlado em caso de falha do worker.

### Mapeamento de Coordenadas DPI-Aware e Multi-Monitor
1. O `desktopCapturer` captura o monitor da janela em foco (ou o monitor selecionado pelo usuário).
2. A imagem é redimensionada no Main para no máximo **1280px** no maior lado antes de ser enviada ao modelo, preservando a proporção.
3. O Main armazena os metadados da captura (`displayId`, `bounds` lógicos, `scaleFactor`, dimensões da imagem enviada) e converte qualquer coordenada `(x, y)` retornada pelo modelo:
   `imagem enviada → coordenadas lógicas do monitor → coordenadas físicas absolutas na tela virtual (0..65535 para SendInput MOUSEEVENTF_VIRTUALDESK)`.

### Matriz de Risco em 3 Níveis

| Nível | Ações | Comportamento |
| :--- | :--- | :--- |
| **1. Execução Direta** (com opt-in ativo) | `screenshot`, `inspect_ui` (árvore UIA), `type_text`, `press_enter`, `scroll`, `click` / `double_click` em elementos comuns | Executa imediatamente sem modal de confirmação extra. |
| **2. Confirmação Explícita** | `open_app`; atalhos potencialmente destrutivos/sistema (`Alt+F4`, `Ctrl+W`, `Delete`, `Win+R`; `Ctrl+Alt+Del` é **bloqueado**); cliques em elementos UIA cujo nome/tipo indique ação sensível (*Excluir/Delete, Enviar/Send, Comprar/Pay, Confirmar/Confirm, Desinstalar, Formatar*) | Pausa e cria um `ConfirmationRequest` exibido na `MainWindow` (ou popover compacto ancorado ao `MascotWindow` quando minimizado). Aceita clique nos botões **Confirmar/Cancelar** ou comando de voz *"confirmar"* / *"cancelar"*. |
| **3. *Kill Switch*** | Atalho global **`Shift+Esc`** ou botão vermelho sempre visível enquanto `ComputerUseMode` está ativo | Aborta imediatamente a ação em curso, cancela `ConfirmationRequest` pendente e desativa o `ComputerUseMode`. |

### Segurança de `open_app` e Bloqueio UAC/UIPI
- `open_app` **nunca** concatena comandos em `cmd /c` ou shell livre; resolve o alvo por caminho executável validado, nome de aplicativo conhecido/menu Iniciar ou `ShellExecute` seguro sem argumentos arbitrários de shell, sempre passando pelo Nível 2 (`ConfirmationRequest`).
- **Detecção de janela elevada (`ElevatedWindowBlock`):** Antes de enviar qualquer clique/tecla, o worker .NET consulta o token do processo dono da janela alvo. Se a janela alvo estiver elevada (Administrador/UAC) e o Astrogildo rodar como Usuário Padrão, a ação é bloqueada preventivamente retornando o código `ELEVATED_WINDOW_BLOCKED` com o nome do processo alvo, exibindo orientação clara na UI sobre a restrição de UIPI do Windows (sem auto-elevação silenciosa).

---

## 9. Diagnóstico de Permissões e Ambiente no Windows (`EnvironmentDiagnostic`)

Painel dedicado nas Configurações (e acessível por alerta guiado quando houver pendência crítica) verificando 5 itens:

1. **Microfone:** verifica permissão e lista dispositivos de entrada detectados + botão que abre diretamente `ms-settings:privacy-microphone` no Windows.
2. **Privilégios (UAC / UIPI):** informa se o app está rodando como *Usuário Padrão* ou *Administrador* e explica o impacto em janelas elevadas (`ElevatedWindowBlock`).
3. **Atalho Global (Push-to-Talk):** exibe se `uiohook-napi` está ativo (`push_to_talk` + `toggle`) ou em fallback `globalShortcut` (`toggle` apenas).
4. **Worker Computer-Use:** botão **"Testar Worker"** que executa um ping no `ComputerUseWorker` validando PowerShell, `.NET UIAutomationClient` e leitura de métricas de tela.
5. **Chaves de API (`.env.local`):** exibe o status booleano (`configurada` / `ausente`) de `OPENAI_API_KEY`, `GEMINI_API_KEY`, `EXA_API_KEY` e `BRAVE_API_KEY` + botão **"Recarregar `.env.local`"** para aplicar chaves recém-adicionadas sem reiniciar o app.

---

## 10. Segurança, Contratos IPC e Protocolo de Assets

### Hardening do Electron
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` em todas as `BrowserWindow`.
- `Content-Security-Policy` restritiva no Renderer bloqueando `unsafe-inline` de scripts, origens externas arbitrárias e `eval`.
- Renderização de **Mermaid** com `securityLevel: 'strict'` e **Markdown** sanitizado (sem HTML executável).
- Protocolo customizado **`app-asset://`**: serve arquivos exclusivamente de dentro do diretório `data/` resolvido, validando `path.resolve` contra *path traversal* (`..`) antes de responder.

### Contratos IPC (`preload.ts` ↔ Main com Validação Zod)

Todos os payloads recebidos em `ipcMain.handle` e `ipcMain.on` são validados com **Zod** antes de qualquer execução.

| Canal IPC | Direção | Descrição |
| :--- | :--- | :--- |
| `settings:get` / `settings:update` | Renderer → Main | Lê ou atualiza preferências, provedores ativos, atalhos e posição do mascote. |
| `secrets:status` / `secrets:reload` | Renderer → Main | Retorna status booleano das chaves e recarrega `.env.local`. |
| `session:start` / `session:stop` / `session:sendText` | Renderer → Main | Controla ciclo de vida da `Session` e envia texto do usuário. |
| `voice:setMode` / `voice:setMuted` | Renderer → Main | Alterna `push_to_talk` / `toggle` e estado de mute. |
| `personalities:list` / `save` / `delete` | Renderer → Main | Lista presets + `.md`, cria/edita/exclui `.md` em `data/personalities/`. |
| `artifacts:menuSelect` | Renderer → Main | Envia opção clicada de um `Artifact` tipo `menu` para a sessão ativa. |
| `notes:list` / `upsert` / `delete` | Renderer → Main | CRUD manual de `Note`. |
| `records:list` / `upsert` / `delete` | Renderer → Main | CRUD manual de `Record`. |
| `thumbnails:getBoard` / `revert` / `export` | Renderer → Main | Consulta `ThumbnailBoard`, reverte `ThumbnailVersion` e exporta PNG. |
| `computerUse:setEnabled` / `respondConfirmation` / `kill` | Renderer → Main | Opt-in do `ComputerUseMode`, resposta a `ConfirmationRequest` e `KillSwitch`. |
| `window:showMain` / `hideToMascot` / `mascotSetIgnoreMouse` | Renderer → Main | Alternância entre janelas e *click-through* dinâmico da `MascotWindow`. |
| `diagnostics:run` / `openMicSettings` | Renderer → Main | Executa os 5 checks de ambiente e abre `ms-settings:privacy-microphone`. |
| `state:sync` / `avatar:state` / `artifact:event` / `computerUse:confirmation` | Main → Renderers | Eventos sincronizados para `MainWindow` e `MascotWindow`. |

---

## 11. Persistência Local (`data/`) e Schemas

Todas as gravações JSON utilizam **escrita atômica** (`writeFile` em `.tmp` no mesmo diretório + `rename` sobrescrevendo o destino).

### Layout em `data/`

```text
data/
├── settings.json                 # Configurações gerais, provedores, modelos, atalhos, posição do mascote
├── sessions/
│   └── <sessionId>.json          # Histórico de mensagens, provedor usado, IDs de artefatos
├── artifacts/
│   └── <sessionId>/<artifactId>.json
├── thumbnails/
│   ├── board.json                # Lista numerada de cards e versões (ThumbnailVersion)
│   └── images/<thumbId>-v<N>.png
├── notes/
│   └── <noteId>.json             # Título, conteúdo Markdown, timestamps
├── records/
│   └── <recordId>.json           # Título, schema/colunas ou pares chave-valor, itens
└── personalities/
    └── <slug>.md                 # Personalidades customizadas em Markdown
```

### Política de Retenção
- `sessions/` e `artifacts/` aplicam retenção configurável (padrão: manter as **50 sessões mais recentes**).
- `notes/`, `records/`, `thumbnails/` e `personalities/` **nunca** são apagados automaticamente pela política de retenção.

---

## 12. Estratégia de Testes, Edge Cases e Critérios de Aceite

### Estratégia de Testes (`Vitest`)
- **Adaptadores de IA e Busca (mocked):** tradução de eventos OpenAI Realtime e Gemini Live, downsampling 24kHz → 16kHz, contrato unificado Exa/Brave e fallback sem chave.
- **Push-to-Talk & VAD:** máquina de estados do PTT garantindo *tail* de 250ms antes do commit/end-of-stream.
- **Segurança & IPC:** rejeição de payloads inválidos via Zod, bloqueio de *path traversal* em `app-asset://` e composição em camadas de `Personality`.
- **Persistência:** escrita atômica e política de retenção das 50 sessões preservando notas/registros/thumbnails.
- **Computer-Use:** conversão de coordenadas DPI-aware multi-monitor, classificação da matriz de risco (níveis 1/2/3), parser JSON-lines do worker e tratamento de `ELEVATED_WINDOW_BLOCKED`.

### Edge Cases Críticos Cobertos
1. **Monitor desconectado ou troca de escala DPI com mascote oculto:** *clamp* automático recoloca a `MascotWindow` dentro de área visível.
2. **Falha no `uiohook-napi`:** degradação transparente para `globalShortcut` em modo *Toggle* com aviso no `EnvironmentDiagnostic`.
3. **Troca de provedor ou personalidade com áudio tocando:** cancelamento limpo da fila de playback antes da reconexão.
4. **App iniciado sem nenhuma chave em `.env.local`:** UI abre normalmente, exibe status booleano ausente e orienta configuração.
5. **Tentativa de clique em Gerenciador de Tarefas / CMD Admin:** bloqueio preventivo com `ELEVATED_WINDOW_BLOCKED` sem travar o worker.

### Critérios de Aceite do MVP
- [ ] Sessão de voz em tempo real funcional com **OpenAI Realtime** e **Gemini Live**, com troca em runtime preservando contexto.
- [ ] **Push-to-Talk** global (`F9`) com *tail* de 250ms e **Toggle** (`Ctrl+Shift+Space`) funcionando inclusive com foco em outros apps ou no modo mascote.
- [ ] **Mascote Flutuante** transparente, *always-on-top*, *click-through* em áreas vazias, arrastável entre monitores e com System Tray funcional.
- [ ] **Artifact Panel** renderizando Markdown, menus interativos, Mermaid, imagens, progresso, Notas & Registros editáveis e **YouTube Thumbnail Board** numerado (`#N`) com versionamento.
- [ ] **Personalidades** com presets embutidos + criação/edição de `.md` em `data/personalities/` aplicadas em runtime sem quebrar travas de segurança.
- [ ] **Busca Web** opcional (Exa / Brave / desativada) funcionando sem quebrar o app na ausência de chaves.
- [ ] **Computer-Use Mode** (opt-in) com captura DPI-aware, UIA, confirmação explícita para ações de risco, detecção de janelas elevadas (UAC/UIPI) e *kill switch* `Shift+Esc`.
- [ ] **Diagnóstico de Ambiente** no Windows cobrindo microfone, UAC, hook global, teste do worker e recarga de `.env.local`.
