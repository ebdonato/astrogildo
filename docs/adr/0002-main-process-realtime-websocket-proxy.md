# Proxy WebSocket Unificado no Processo Main para Voz em Tempo Real

Decidimos centralizar as conexões de voz em tempo real (OpenAI Realtime API e Gemini Multimodal Live API) em um proxy WebSocket unificado no processo Main, trocando frames PCM16 com o Renderer (`AudioWorklet` com AEC nativo do Chromium) através de `MessageChannelMain`.

## Considered Options

- **Arquitetura híbrida (WebRTC no Renderer para OpenAI com token efêmero + proxy WebSocket no Main para Gemini)**: descartada para evitar manter dois contratos de transporte e áudio distintos no Renderer, além de dificultar o controle determinístico do Push-to-Talk e a centralização do *tool calling*.

## Consequences

- 100% das chaves de API e do tráfego externo permanecem isolados no processo Main, sem exposição ao Renderer.
- O controle de *Push-to-Talk* (commit explícito no `keyup`) e a execução de ferramentas locais seguem um fluxo único e previsível independente do provedor ativo.
- O adaptador Gemini no Main precisa realizar downsampling leve de 24kHz para 16kHz no envio, enquanto o Renderer mantém uma fila de playback 24kHz cancelável instantaneamente no *barge-in*.
