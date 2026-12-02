# Harbour Goods — Canonical Multimodal UI

Single-source declarative action schema (`public/lib/canonical-schema.js`) powering a **Harbour Goods Self-Service Order Return & Support Portal** (Order `#HG-4821`), projecting both accessible semantic HTML `<form>` controls (with conditional `visibleWhen` fields, declarative WebMCP attributes, and Invoker Commands) and typed imperative WebMCP tools (`registerTool`) backed by one deterministic order reducer and FNV-1a state hash.

## Motivating Essays & Primary Specifications

- https://aifoc.us/elements/
- https://aifoc.us/webmcp-is-the-new-web-intents/
- https://webmachinelearning.github.io/webmcp/
- https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Invoker_commands

## Architecture

- **`public/lib/canonical-schema.js` (+ `.d.ts`)**: Defines Harbour Goods `ACTION_DEFINITIONS` (`request_refund`, `exchange_size`, `report_delivery_issue`), `AGENT_PRESETS`, and `DRIFT_SPECS`, derives Draft 2020-12 JSON Schema with `if`/`then` and `allOf` (`deriveJsonSchema()`) plus WebMCP tool definitions (`deriveWebMcpTools()`), normalizes `FormData` (`coerceFormData()`), validates arguments (`validateActionArgs()` and `validateDriftedAgentCall()`), applies pure order transitions (`reduceState()`), and hashes canonical JSON (`hashState()` with 64-bit FNV-1a).
- **`src/worker.ts`**: Cloudflare Worker serving static assets (with `HEAD` support and `Cache-Control: no-cache`), `GET`/`HEAD /api/schema`, and `POST /api/validate-action` (returning `200`, `422`, or `400 PARITY_DRIFT_ERROR` in drift simulation mode) with strict `Content-Security-Policy` headers.
- **`public/index.html`, `public/styles.css`, `public/app.js`**: Real-world Order `#HG-4821` card (*Coastal Waterproof Jacket £145* and *Merino Watch Beanie £38*) updating live between `Delivered`, `Return Approved`, `Exchange Queued`, and `Escalated #INC-402`, paired with dynamic self-service action tabs, an **AI Agent Driving This Page (WebMCP)** comparator with 3 one-click customer requests, a **Simulate Parity Drift (Break Sync)** / **Restore Single-Source Spec** toggle, and a collapsible **Under the hood** drawer with raw JSON Schema, FNV-1a hash proofs, and HTTP wire trace.

## Verification

```sh
npm run check
```
