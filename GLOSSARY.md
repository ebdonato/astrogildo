# Astrogildo

Assistente pessoal local para Windows com interação por voz em tempo real, painel visual de artefatos, geração iterativa de imagens e automação assistida do sistema operacional.

## Language

### Sessão e Voz

**Session**:
Uma interação contínua entre o usuário e o assistente, reunindo histórico de voz ou texto, provedor ativo e os **Artifact** produzidos durante o atendimento.
_Avoid_: Chat, conversation, thread

**VoiceInputMode**:
O modo de acionamento do microfone escolhido pelo usuário: `Push-to-Talk` (transmite apenas enquanto o atalho é mantido pressionado) ou `Toggle` (alterna abertura contínua com detecção automática de fala).
_Avoid_: Mic mode, talk mode

**AvatarState**:
O estado visual atual do assistente (`idle`, `listening`, `thinking`, `speaking`, `working` ou `error`), refletido simultaneamente na **MainWindow** e na **MascotWindow**.
_Avoid_: Status, mood

**Personality**:
O conjunto de instruções de estilo, tom e vocabulário que define como o assistente se expressa, escolhido entre perfis pré-definidos ou arquivos Markdown customizados pelo usuário.
_Avoid_: Persona, prompt, character

### Interface e Janelas

**MainWindow**:
A janela completa da aplicação, exibindo o avatar do assistente, controles de voz, histórico da **Session**, **ArtifactPanel** e configurações.
_Avoid_: Full app, dashboard

**MascotWindow**:
A janela compacta, transparente e sempre visível que sobrepõe a área de trabalho como um mascote flutuante quando a **MainWindow** está oculta.
_Avoid_: Widget, mini window, floating icon

**ArtifactPanel**:
A área lateral da **MainWindow** dedicada a renderizar **Artifact**, consultar **Note** e **Record**, e operar o **ThumbnailBoard**.
_Avoid_: Side panel, output view

### Artefatos e Produção

**Artifact**:
Uma saída visual ou estruturada gerada pelo assistente durante uma **Session**, incluindo documentos Markdown, menus interativos, diagramas, imagens ou indicadores de progresso.
_Avoid_: Output, card, widget

**ThumbnailBoard**:
O quadro persistente de miniaturas numeradas para YouTube, onde cada item é identificado por número (`#1`, `#2`, ...) e pode ser iterado por voz ou interface.
_Avoid_: Gallery, image list

**ThumbnailVersion**:
Uma iteração específica de imagem e prompt pertencente a um item do **ThumbnailBoard**, preservada para comparação ou restauração.
_Avoid_: Revision, edit history

**Note**:
Um documento Markdown persistente criado ou editado pelo assistente ou manualmente pelo usuário fora do ciclo efêmero de uma única **Session**.
_Avoid_: Memo, document

**Record**:
Um registro estruturado de dados (pares chave-valor ou tabelas) mantido de forma persistente para consulta e edição pelo usuário e pelo assistente.
_Avoid_: Entry, table row

### Automação e Segurança

**ComputerUseMode**:
O modo opcional de controle do sistema operacional Windows, desativado por padrão, que habilita captura de tela, inspeção de interface e envio de ações de mouse e teclado.
_Avoid_: OS control, automation mode

**ConfirmationRequest**:
A solicitação explícita exibida ao usuário antes de executar uma ação sensível ou potencialmente destrutiva no **ComputerUseMode**, aceitando aprovação por clique ou voz.
_Avoid_: Approval dialog, safety prompt

**ElevatedWindowBlock**:
O bloqueio preventivo acionado quando o usuário ou o assistente tenta interagir com uma janela executada com privilégios elevados (Administrador/UAC) enquanto o aplicativo roda sem elevação.
_Avoid_: Admin error, permission failure

**KillSwitch**:
O mecanismo de emergência global (`Shift+Esc` ou botão dedicado) que interrompe imediatamente qualquer ação em curso e desativa o **ComputerUseMode**.
_Avoid_: Emergency stop, abort

**EnvironmentDiagnostic**:
A verificação guiada das condições locais necessárias para o funcionamento completo no Windows, cobrindo microfone, privilégios UAC, atalho global, automação e chaves configuradas.
_Avoid_: Health check, setup wizard
