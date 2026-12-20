# Arquitetura de Duas Janelas para MainWindow e MascotWindow

Decidimos implementar a janela principal (`MainWindow`) e o mascote flutuante (`MascotWindow`) como duas `BrowserWindow` independentes no Electron, em vez de redimensionar uma única janela. Ao minimizar para o modo mascote, a `MainWindow` é apenas ocultada (`hide()`) e o estado permanece sincronizado a partir do processo Main.

## Considered Options

- **Janela única redimensionável com alternância de transparência/frame**: descartada porque no Windows o atributo `transparent: true` compromete recursos nativos do DWM (Aero Snap, maximização padrão e sombras), além de alternar frame/transparência dinamicamente gerar artefatos visuais e exigir reconstrução de contexto.

## Consequences

- O processo Main atua como fonte única de verdade, sincronizando estado do avatar, sessão e confirmações entre `MainWindow` e `MascotWindow`.
- A `MascotWindow` exige *click-through* dinâmico (`setIgnoreMouseEvents`) para áreas transparentes e persistência/clamp de posição por `displayId` em cenários multi-monitor e mudança de escala DPI.
- Ocultar a `MainWindow` em vez de fechá-la mantém o pipeline de áudio e o histórico da sessão ativos sem reconexões.
