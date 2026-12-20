# 11: ComputerUseMode no Windows: Worker PowerShell/.NET, DPI-Aware e UIA

**What to build:** Entregar o `ComputerUseMode` bloqueado por padrão (opt-in explícito com indicador visual constante), respaldado pelo worker persistente em PowerShell + .NET via JSON-lines (ADR-0003), captura de tela multi-monitor com mapeamento centralizado DPI-aware (máx. 1280px → tela virtual física), inspeção via Windows UI Automation e execução direta das ações de Nível 1 (`screenshot`, `inspect_ui`, `type_text`, `press_enter`, `scroll`, `click`/`double_click` comum).

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** ready-for-agent

- [ ] `ComputerUseMode` inicia sempre desativado ao abrir o app; ativá-lo exibe indicador visual permanente e inicia o worker persistente sob demanda.
- [ ] Captura de tela redimensiona para no máximo 1280px no maior lado e converte coordenadas do modelo com precisão para a tela virtual física considerando escala DPI e múltiplos monitores.
- [ ] Ações de Nível 1 (`screenshot`, `inspect_ui`, `type_text`, `press_enter`, `scroll`, `click`/`double_click` em elementos comuns) executam sem confirmação extra, sem cold start por comando.
- [ ] Protocolo JSON-lines trata timeouts e reinicia o worker de forma controlada em caso de queda.
- [ ] Botão "Testar Worker" no `EnvironmentDiagnostic` executa validação real de PowerShell/.NET e UIA; testes unitários cobrem mapeamento DPI e parser do protocolo.
