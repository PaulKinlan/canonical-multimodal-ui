# Canonical Multimodal UI

Single-source declarative action schema (`public/lib/canonical-schema.js`) projecting into both semantic HTML `<form>` controls (with declarative WebMCP attributes and Invoker Commands) and imperative WebMCP JSON tools (`registerTool`) backed by one deterministic state reducer and FNV-1a state hash.

## Motivating Essays & Primary Specifications

- https://aifoc.us/elements/
- https://aifoc.us/webmcp-is-the-new-web-intents/
- https://webmachinelearning.github.io/webmcp/
- https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Invoker_commands

## Architecture

- **`public/lib/canonical-schema.js` (+ `.d.ts`)**: Defines `ACTION_DEFINITIONS` (`add_item`, `update_priority`, `assign_owner`, `archive_completed`), derives Draft 2020-12 JSON Schema (`deriveJsonSchema()`) and WebMCP tool definitions (`deriveWebMcpTools()`), normalizes `FormData` (`coerceFormData()`), validates arguments (`validateActionArgs()`), applies pure transitions (`reduceState()`), and hashes canonical JSON (`hashState()` with 64-bit FNV-1a).
- **`src/worker.ts`**: Cloudflare Worker serving `/`, `GET /api/schema`, and `POST /api/validate-action` with explicit `Content-Security-Policy` headers.
- **`public/index.html`, `public/styles.css`, `public/app.js`**: Split workspace comparing Human DOM Forms against Headless WebMCP Tool invocations with live state parity hashes, Invoker Commands (`commandfor`) with JS `CommandEvent` fallback, and a Wire Inspector.

## Verification

```sh
npm run check
```
