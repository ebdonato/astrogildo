# 04: Adaptador Gemini Multimodal Live e Troca de Provedor de Voz em Runtime

**What to build:** Adicionar suporte à Gemini Multimodal Live API sob o mesmo proxy WebSocket no processo principal (incluindo downsampling 24kHz → 16kHz no envio) e permitir alternar o provedor de voz (OpenAI ↔ Gemini) nas Configurações durante uma `Session` ativa sem perder histórico nem artefatos.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** ready-for-agent

- [ ] `Session` de voz e texto funciona ponta a ponta com Gemini Live, convertendo PCM16 24kHz para 16kHz no envio e reproduzindo saída 24kHz normalmente.
- [ ] Trocar o provedor de voz nas Configurações durante uma `Session` ativa encerra a conexão anterior, limpa a fila de áudio em reprodução, reconecta no novo provedor e injeta resumo do contexto recente.
- [ ] Histórico exibido na `MainWindow` permanece intacto após a troca de provedor.
- [ ] Provedor sem chave configurada aparece desabilitado com indicação clara na UI.
- [ ] Testes com mocks validam o adaptador Gemini (incluindo downsampling) e o fluxo de reconexão com contexto.
