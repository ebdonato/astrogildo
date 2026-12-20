# 10: MascotWindow Flutuante, System Tray e Auto-Restauração

**What to build:** Entregar a `MascotWindow` independente (ADR-0001) — compacta, transparente, sem bordas e *always-on-top* — sincronizada com o processo principal, com *click-through* dinâmico, arrasto multi-monitor com persistência e *clamp* de DPI, ícone no System Tray e auto-restauração configurável da `MainWindow` ao gerar artefatos relevantes.

**Blocked by:** 07: ArtifactPanel Interativo: Markdown, Menus, Mermaid, Progresso, Note e Record

**Status:** ready-for-agent

- [ ] Minimizar ou clicar em fechar (`X`) na `MainWindow` oculta a janela principal mantendo a `Session` ativa e exibe a `MascotWindow` com o mesmo avatar e `AvatarState`.
- [ ] Regiões transparentes da `MascotWindow` permitem *click-through* para aplicativos abaixo, capturando mouse apenas sobre o mascote e seus mini-controles.
- [ ] Mascote pode ser arrastado entre múltiplos monitores; posição e monitor são salvos e ajustados por *clamp* seguro se o monitor for desconectado ou mudar de escala DPI.
- [ ] System Tray oferece ações rápidas (Abrir, Modo Mascote, Mutar, Sair) e um clique no mascote restaura a `MainWindow`.
- [ ] Auto-restauração (configurável, ligada por padrão) reabre a `MainWindow` ao gerar artefatos ricos, mas nunca abre para artefatos do tipo `progress`.
