# 04: Adaptador Gemini Multimodal Live e Troca de Provedor de Voz em Runtime

**What to build:** Adicionar suporte à Gemini Multimodal Live API sob o mesmo proxy WebSocket no processo principal (incluindo downsampling 24kHz → 16kHz no envio) e permitir alternar o provedor de voz (OpenAI ↔ Gemini) nas Configurações durante uma `Session` ativa sem perder histórico nem artefatos.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** resolved

- [x] `Session` de voz e texto funciona ponta a ponta com Gemini Live, convertendo PCM16 24kHz para 16kHz no envio e reproduzindo saída 24kHz normalmente.
- [x] Trocar o provedor de voz nas Configurações durante uma `Session` ativa encerra a conexão anterior, limpa a fila de áudio em reprodução, reconecta no novo provedor e injeta resumo do contexto recente.
- [x] Histórico exibido na `MainWindow` permanece intacto após a troca de provedor.
- [x] Provedor sem chave configurada aparece desabilitado com indicação clara na UI.
- [x] Testes com mocks validam o adaptador Gemini (incluindo downsampling) e o fluxo de reconexão com contexto.

## Comments

- **Merge commit:** `bef6204690c2dc4f3fbf1b830ac7329a16a079ce` (`ticket/04-gemini-live` -> `feat/astrogildo-mvp`)
- **Verification:** `npm.cmd test` (13 test files, 56 tests passed), `npm.cmd run typecheck` (passed), and `npm.cmd run build` (passed).
- **Key files merged:**
  - `electron/realtime/RealtimeAdapter.ts`
  - `electron/realtime/GeminiLiveAdapter.ts`
  - `electron/realtime/OpenAIRealtimeAdapter.ts`
  - `electron/realtime/pcmResample.ts`
  - `electron/realtime/RealtimeOrchestrator.ts`
  - `electron/ipc/registerIpcHandlers.ts`
  - `src/App.tsx`
  - `src/components/Settings/SettingsModal.tsx`
  - `src/components/Settings/providerOptions.ts`
  - `tests/geminiLiveAdapter.test.ts`
  - `tests/realtimeOrchestrator.test.ts`
  - `tests/settingsProviderOptions.test.ts`
