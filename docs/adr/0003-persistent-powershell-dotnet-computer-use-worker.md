# Worker Persistente em PowerShell + .NET para Computer-Use no Windows

Decidimos implementar a camada de controle do Windows (`electron/windows/`) usando um worker persistente em PowerShell + .NET iniciado sob demanda e comunicado via `stdin`/`stdout` (JSON-lines), encapsulando `SendInput` DPI-aware, `UIAutomationClient` e detecção de processos elevados (UAC/UIPI).

## Considered Options

- **`@nut-tree-fork/nut-js` + scripts PowerShell avulsos para UIA**: descartado por depender de compilação nativa C++ (`node-gyp`/`electron-rebuild`), não oferecer suporte nativo à árvore do Windows UI Automation e pagar o custo de cold start do PowerShell a cada inspeção.
- **Binário auxiliar compilado em C# ou Rust**: descartado no MVP para evitar exigir SDK adicional no ambiente de desenvolvimento e simplificar a manutenção dentro do próprio repositório Node/TypeScript.

## Consequences

- Elimina o custo de cold start por comando e dispensa compilação nativa C++ para automação de entrada e UIA.
- Exige um protocolo JSON-lines resiliente no Main com timeouts explícitos, detecção de queda/reinício do worker e sanitização estrita de argumentos sem interpolação de shell.
