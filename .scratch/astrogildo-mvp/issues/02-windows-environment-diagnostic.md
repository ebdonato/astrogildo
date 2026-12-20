# 02: EnvironmentDiagnostic de Permissões e Ambiente no Windows

**What to build:** Entregar o painel de `EnvironmentDiagnostic` acessível nas Configurações (e em alerta guiado quando houver pendência crítica), permitindo ao usuário verificar microfone, privilégios UAC/UIPI, status de chaves `.env.local` com recarga a quente, além de exibir slots de status para atalho global e worker de automação.

**Blocked by:** 01: Bootstrap da MainWindow, Persistência Local e Configurações Seguras

**Status:** ready-for-agent

- [ ] Verifica disponibilidade/permissão de microfone e oferece botão que abre diretamente as Configurações de Privacidade do Microfone no Windows (`ms-settings:privacy-microphone`).
- [ ] Detecta e exibe se o app está rodando como Usuário Padrão ou Administrador, explicando o impacto de UIPI sobre janelas elevadas.
- [ ] Lista o status booleano de cada chave esperada (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `EXA_API_KEY`, `BRAVE_API_KEY`) e permite recarregar `.env.local` sem reiniciar o aplicativo.
- [ ] Exibe slots claros de status para o hook global de teclado e para o teste do worker de `ComputerUseMode`.
- [ ] Testes cobrem o agregador de diagnósticos e a recarga de credenciais sem exposição de segredos.
