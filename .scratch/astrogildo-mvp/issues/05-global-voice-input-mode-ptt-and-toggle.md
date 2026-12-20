# 05: VoiceInputMode Global: Push-to-Talk (uiohook-napi) e Toggle

**What to build:** Entregar controle global de `VoiceInputMode` no Windows funcionando mesmo sem foco na janela: modo `Push-to-Talk` (`F9` padrão) com captura de pressionar/soltar via `uiohook-napi` e modo `Toggle` (`Ctrl+Shift+Space` padrão), ambos reconfiguráveis na UI, integrados ao VAD dos provedores e com fallback automático para `globalShortcut`.

**Blocked by:** 03: Session em Tempo Real (OpenAI Realtime Proxy) + Áudio, Texto e Avatar

**Status:** ready-for-agent

- [ ] Em modo `Push-to-Talk`, o server VAD do provedor fica desabilitado; o áudio só transmite enquanto o atalho está pressionado e, ao soltar, aplica *tail* de 250ms antes de enviar o sinal explícito de fim de turno (OpenAI e Gemini).
- [ ] Em modo `Toggle`, o server VAD permanece habilitado com suporte a *barge-in* e o atalho alterna ativação/mute rapidamente.
- [ ] Atalhos padrão (`F9` e `Ctrl+Shift+Space`, compatíveis com ABNT2) funcionam globalmente fora de foco e podem ser reconfigurados nas Configurações.
- [ ] Em caso de falha na inicialização do hook nativo, o sistema degrada automaticamente para `globalShortcut` (modo `Toggle`) e reporta o estado no `EnvironmentDiagnostic`.
- [ ] Testes cobrem a máquina de estados do *Push-to-Talk* (incluindo *tail* de 250ms) e a lógica de fallback.
