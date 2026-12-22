# Research: Can OpenCode Be Used as an LLM Provider?

> **Short answer:** **Yes — in two distinct ways**, depending on whether you want a **hosted LLM API** or a **local headless coding agent**:
> 1. **Hosted LLM API (OpenCode Console Inference API / legacy Zen & OpenCode Go):** **Yes, directly.** OpenCode's hosted gateway exposes standard OpenAI-compatible, Anthropic-compatible, and Gemini-compatible HTTP/WebSocket endpoints authenticated with a Console API key — subject to paid-tier/subscription rules (free-tier models are blocked for external clients).
> 2. **Local OpenCode (`opencode serve`, `@opencode/sdk`, `opencode run`, `opencode acp`):** **Yes as a headless agent backend, but NO as a drop-in OpenAI `/v1/chat/completions` proxy.** Local OpenCode is an agent harness wrapping upstream providers and exposes its own session/event HTTP API, in-process JS/TS SDK, CLI, and ACP JSON-RPC interface — not a raw stateless LLM completion endpoint.

---

## 1. What OpenCode Actually Is

**OpenCode** (`opencode.ai`, source at [`anomalyco/opencode`](https://github.com/anomalyco/opencode), originally `sst/opencode`, maintained by Anomaly Innovations, Inc.) is an open-source AI coding agent with a client/server architecture.

It is **not** a foundation-model vendor. Instead, its ecosystem has two separate layers that are easy to conflate:

| Layer | What it is | Acts as a raw LLM provider? |
| :--- | :--- | :--- |
| **OpenCode Hosted Gateway** (Console Inference API, formerly **OpenCode Zen**, plus **OpenCode Go**) | Cloud model gateway hosted at `https://opencode.ai/inference` routing to curated frontier and open-weight models | **Yes** — exposes OpenAI, Anthropic, and Gemini API formats |
| **Local OpenCode Runtime** (`opencode`, `opencode serve`, `opencode service`, `@opencode/sdk`, `opencode acp`) | Local coding-agent harness managing sessions, workspaces, tools, diffs, permissions, and upstream provider adapters | **No** — exposes OpenCode's own agentic session/event API, not `/v1/chat/completions` |

*Sources: [OpenCode Docs](https://opencode.ai/docs), [OpenCode GitHub Repository](https://github.com/anomalyco/opencode), [OpenCode Terms](https://opencode.ai/terms).*

---

## 2. Option A: OpenCode Hosted Gateway (Console Inference API / Zen / Go)

If you want an **external application to call OpenCode as a standard LLM provider**, use OpenCode's hosted gateway rather than the local coding agent.

### Supported API Endpoints

OpenCode's hosted gateway — originally branded **OpenCode Zen** (`/zen/v1/`, still retained as a legacy alias) and now published under the **OpenCode Console Inference API** — exposes standard provider-compatible routes under `https://opencode.ai/inference`:

- **OpenAI Chat Completions:** `POST https://opencode.ai/inference/openai/v1/chat/completions`
- **OpenAI Responses:** `POST https://opencode.ai/inference/openai/v1/responses`
- **OpenAI Responses WebSocket (persistent text/response stream):** `wss://opencode.ai/inference/openai/v1/responses` (or `wss://opencode.ai/inference/go/openai/v1/responses` for Go subscriptions)
- **Anthropic Messages:** `POST https://opencode.ai/inference/anthropic/v1/messages`
- **Google / Gemini GenerateContent:** `POST https://opencode.ai/inference/google/v1beta/models/<model>:generateContent`
- **Legacy Zen base path:** `https://opencode.ai/zen/v1/`

*Sources: [OpenCode Inference API Docs](https://opencode.ai/docs/inference), [OpenCode Zen / Console Models](https://opencode.ai/docs/zen), [OpenCode Go Docs](https://opencode.ai/docs/go).*

### Authentication & External Client Rules

1. **Bearer Token:** Pass a personal API key or Console service account key via `Authorization: Bearer <token>`.
2. **Free-Tier Restriction (`HTTP 403`):** Free-tier chat models are restricted to the official OpenCode application. Calling free-tier models from an external client returns **HTTP 403** (`FreeTierError`). External apps must use pay-as-you-go workspace balance or an active **OpenCode Go** subscription.
3. **OpenCode Go External-Client Requirements:** OpenCode Go (`https://opencode.ai/inference/go`, fixed-rate monthly tiers for coding models) can be used from external clients, but requires:
   - Typical coding-agent traffic patterns;
   - A distinct `User-Agent` identifying the client (not a generic HTTP/SDK default);
   - A stable session header `x-opencode-session: ses_...` on every request for conversation routing and prompt caching.
   Apps that cannot send a session ID must use pay-as-you-go models instead of Go.

*Sources: [OpenCode Inference API Docs](https://opencode.ai/docs/inference), [OpenCode Go Docs](https://opencode.ai/docs/go).*

---

## 3. Option B: Local OpenCode as a Headless Agent Backend

If you want another application to **drive a local OpenCode installation** (reusing its configured providers, workspace awareness, and coding tools), OpenCode supports four programmatic interfaces — none of which is a stateless OpenAI `/v1/chat/completions` proxy:

### 1. Local HTTP Server (`opencode serve` / `opencode service`)
- `opencode serve` runs the OpenCode HTTP server in the foreground (supporting `--hostname`, `--port`, and CORS options; default port `4096` in v1 setups), while `opencode service` manages a shared local background daemon.
- Exposes OpenCode's **own OpenAPI 3.1 HTTP + SSE API** centered on stateful agent sessions (`/api/session`) and real-time event streams (`/api/event`), not `/v1/chat/completions`.
- Authenticated via **HTTP Basic Auth** (username `opencode`, password via `OPENCODE_PASSWORD` or auto-generated at startup).

*Sources: [OpenCode Server Docs](https://opencode.ai/docs/server), [OpenCode CLI Docs](https://opencode.ai/docs/cli).*

### 2. JavaScript / TypeScript SDK (`@opencode/sdk` / legacy `@opencode-ai/sdk`)
- **Modern v2 (`@opencode/sdk` & `@opencode/client`):** `OpenCode.create()` embeds the OpenCode server directly in-process and routes calls through its HTTP router in memory (no network listener required), exposing typed APIs such as `opencode.sessions.create(...)`, `opencode.sessions.prompt(...)`, and event streams. `@opencode/client` connects to a remote/local server over HTTP. OpenCode also publishes `@opencode/ai` as a standalone multi-provider AI library.
- **Legacy v1 (`@opencode-ai/sdk`):** Provided `createOpencode()` and `createOpencodeClient()` targeting the local server (e.g., port `4096`).

*Sources: [OpenCode SDK Docs](https://opencode.ai/docs/sdk), [OpenCode GitHub Repository](https://github.com/anomalyco/opencode).*

### 3. Headless CLI (`opencode run`)
- Executes a single prompt or continues a session without opening the TUI:
  - `opencode run --standalone --model <provider/model> --format json "Prompt"`
- Supports `--format json` (newline-delimited JSON output for script parsing), `--continue`, `--session <id>`, `--file <path>`, and `--agent <name>`.

*Sources: [OpenCode CLI Docs](https://opencode.ai/docs/cli).*

### 4. Agent Client Protocol (`opencode acp`)
- Implements **ACP v1** over newline-delimited JSON-RPC on `stdin`/`stdout` with a private embedded server (no open network port), intended for IDEs/editors (Zed, JetBrains, Neovim) and ACP-compatible host apps.

*Sources: [OpenCode ACP Docs](https://opencode.ai/docs/acp).*

---

## 4. Technical, Auth, and Terms-of-Service Caveats

1. **Agent Harness vs. Raw Model:** Calling local OpenCode invokes an **agent loop** (system instructions, workspace directory binding, built-in file/shell tools, permission checks, and session persistence). If your app wants raw token streaming and owns its own tool-calling loop, wrapping local OpenCode adds latency, prompt-injection surface from agent defaults, and conflicting tool ownership.
2. **Upstream Credentials Still Required Locally:** Local OpenCode does not eliminate upstream auth; it wraps providers configured via `/connect` or `opencode.jsonc` (Anthropic, OpenAI, Gemini, Bedrock, Vertex, Ollama, custom `@opencode/ai/providers/openai-compatible` / `@ai-sdk/openai-compatible` endpoints, or local Claude Agent via `claude auth login`).
3. **Consumer Subscription & ToS Boundaries:** While OpenCode supports OAuth/account logins for third-party subscriptions (such as ChatGPT Plus/Pro or Claude plans), using those credentials through third-party or custom external harnesses remains governed by each upstream provider's Terms of Service. For external applications, official API keys or OpenCode's hosted paid Inference API are the clean, supported path.
4. **Protocol Details (Responses vs. Chat Completions):** OpenCode's own OpenAI provider defaults toward OpenAI's Responses API format. When calling OpenCode's hosted gateway from an external app, explicitly target the endpoint matching your client SDK (`/inference/openai/v1/chat/completions` vs. `/inference/openai/v1/responses` vs. `/inference/anthropic/v1/messages`).

*Sources: [OpenCode Providers Docs](https://opencode.ai/docs/providers), [OpenCode Terms](https://opencode.ai/terms), [OpenCode Inference API Docs](https://opencode.ai/docs/inference), [`anomalyco/opencode` Issues](https://github.com/anomalyco/opencode/issues).*

---

## 5. How OpenCode Fits (and Doesn't Fit) `astrogildo`

Inspecting `astrogildo`'s current provider architecture (`GLOSSARY.md`, `docs/adr/0002-main-process-realtime-websocket-proxy.md`, `electron/store/settingsSchema.ts`, `electron/realtime/`, and `electron/providers/`):

### 1. Realtime Voice Provider (`providers.voice`: `'openai' | 'gemini'`) — **Not a Fit**
- `astrogildo`'s primary interaction model is **bidirectional realtime PCM16 audio over WebSocket** proxied in the Electron Main process (`docs/adr/0002-main-process-realtime-websocket-proxy.md`, `electron/realtime/RealtimeAdapter.ts`):
  - `OpenAIRealtimeAdapter` (`electron/realtime/OpenAIRealtimeAdapter.ts`) connects to `wss://api.openai.com/v1/realtime?model=...` (`OpenAI-Beta: realtime=v1`).
  - `GeminiLiveAdapter` (`electron/realtime/GeminiLiveAdapter.ts`) connects to `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent`.
- Neither local OpenCode nor OpenCode's hosted Inference API exposes the OpenAI Realtime audio WebSocket or Gemini Multimodal Live `BidiGenerateContent` WebSocket. (OpenCode's `wss://opencode.ai/inference/openai/v1/responses` is a text/Responses API WebSocket, not bidirectional PCM16 voice.)
- Using OpenCode as the main voice provider would require replacing the unified `RealtimeAdapter` architecture with a multi-hop STT → HTTP LLM → TTS pipeline, adding latency and breaking native barge-in and unified `Push-to-Talk` / `Toggle` audio streaming.

### 2. Image & Search Providers (`providers.image`, `providers.search`) — **Not a Fit**
- `ImageProviderService` (`electron/providers/ImageProvider.ts`) calls OpenAI Images (`/v1/images/generations`, `/v1/images/edits`) and Gemini `generateContent` with `responseModalities: ['TEXT', 'IMAGE']`. OpenCode's hosted gateway is focused on coding/chat text models, not image generation/editing workflows like `ThumbnailBoard`.
- `WebSearchProvider` (`electron/providers/WebSearchProvider.ts`) targets Exa and Brave Search directly.

### 3. Where OpenCode *Could* Fit in `astrogildo`
- **As a Specialized Coding-Agent Tool (`ToolRouter`):** Rather than replacing `RealtimeAdapter`, `astrogildo` could register a local tool in `electron/tools/ToolRouter.ts` that delegates repository inspection or code-editing tasks to a local OpenCode instance via `@opencode/sdk` (in-process in Electron Main) or `opencode run --format json`. That plays to OpenCode's strengths as a coding agent while keeping OpenAI Realtime / Gemini Live in charge of voice, `AvatarState`, and `Session` flow.
- **As a Text-Only LLM Backend (Future Feature):** If `astrogildo` later adds non-realtime text-only tasks (e.g., background `Session` summarization, `Note`/`Artifact` drafting, or a text-only fallback mode), OpenCode's hosted **Console Inference API** (`https://opencode.ai/inference/openai/v1/chat/completions`) can be integrated cleanly as a standard OpenAI-compatible HTTP provider with an API key stored in `SecretsManager`.
