# 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**What to build:** Entregar a primeira `Session` ponta a ponta de voz e texto usando proxy WebSocket no processo principal para a OpenAI Realtime API (ADR-0002), com captura de áudio PCM16 24kHz com cancelamento de eco, playback cancelável para *barge-in*, entrada de texto opcional na `MainWindow`, histórico local com retenção das 50 sessões mais recentes e avatar SVG/Canvas 2D reagindo a `AvatarState` e RMS.

**Blocked by:** 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**Status:** ready-for-agent

- [ ] Usuário inicia e encerra uma `Session` de voz com a OpenAI Realtime via proxy WebSocket no processo principal, sem expor chaves nem tráfego externo no Renderer.
- [ ] Áudio de entrada (PCM16 24kHz mono) flui por canal dedicado de baixa latência e o áudio de saída é reproduzido em 24kHz com interrupção imediata no *barge-in*.
- [ ] Campo de texto opcional na `MainWindow` envia mensagens na mesma `Session` e registra histórico unificado.
- [ ] Avatar reage suavemente aos estados `idle`, `listening`, `thinking`, `speaking`, `working` e `error`, modulando visualmente pelo nível RMS.
- [ ] Sessões são salvas localmente com retenção automática configurável (padrão: 50 mais recentes), validada por testes automatizados com mocks de WebSocket.
