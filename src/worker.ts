import {
  ACTION_DEFINITIONS,
  ACTION_NAMES,
  DRIFT_SPECS,
  createInitialState,
  deriveJsonSchema,
  deriveWebMcpTools,
  executeAction,
  hashState,
  validateActionArgs,
  validateDriftedAgentCall,
} from "../public/lib/canonical-schema.js";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*",
].join("; ") + ";";

const MAX_BODY_BYTES = 65_536;

function applySecurityHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  next.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  next.delete("X-Frame-Options");
  next.set("X-Content-Type-Options", "nosniff");
  next.set("Referrer-Policy", "strict-origin-when-cross-origin");
  next.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return next;
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
  isHead = false,
): Response {
  const headers = applySecurityHeaders(
    new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  );
  return new Response(isHead ? null : JSON.stringify(payload, null, 2), { status, headers });
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError();
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder().decode(combined);
  if (text.trim().length === 0) {
    return null;
  }
  return JSON.parse(text);
}

class PayloadTooLargeError extends Error {
  constructor() {
    super(`Request body exceeds ${MAX_BODY_BYTES} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    try {
      if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/api/schema") {
        const initialState = createInitialState();
        console.log(
          JSON.stringify({
            message: "schema_requested",
            method: request.method,
            path: url.pathname,
            actionCount: ACTION_NAMES.length,
          }),
        );
        return jsonResponse(
          {
            schemaVersion: "2026-12-02",
            portal: "Harbour Goods — Self-Service Order Return & Support Portal",
            source: "public/lib/canonical-schema.js",
            actions: ACTION_DEFINITIONS,
            actionNames: ACTION_NAMES,
            driftSpecs: DRIFT_SPECS,
            jsonSchema: deriveJsonSchema(),
            webMcpTools: deriveWebMcpTools(),
            initialStateHash: hashState(initialState),
          },
          200,
          undefined,
          request.method === "HEAD",
        );
      }

      if (request.method === "POST" && url.pathname === "/api/validate-action") {
        let body: unknown;
        try {
          body = await readBoundedJson(request);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            return jsonResponse({ ok: false, error: err.message }, 413);
          }
          return jsonResponse(
            {
              ok: false,
              valid: false,
              error: "Request body must be valid JSON.",
            },
            400,
          );
        }

        if (body === null || typeof body !== "object" || Array.isArray(body)) {
          return jsonResponse(
            {
              ok: false,
              valid: false,
              error: "Body must be a JSON object containing { action, args }.",
            },
            400,
          );
        }

        const record = body as Record<string, unknown>;
        const actionName =
          typeof record.action === "string"
            ? record.action
            : typeof record.actionName === "string"
              ? record.actionName
              : typeof record.name === "string"
                ? record.name
                : "";
        const rawArgs = "args" in record ? record.args : record.arguments;
        const driftMode = record.driftMode === true;

        const initialState = createInitialState();
        const baselineHash = hashState(initialState);

        if (driftMode) {
          const driftCheck = validateDriftedAgentCall(actionName, rawArgs);
          if (!driftCheck.valid) {
            console.log(
              JSON.stringify({
                message: "action_parity_drift_rejected",
                action: actionName,
                errorCount: driftCheck.errors.length,
              }),
            );
            return jsonResponse(
              {
                ok: false,
                valid: false,
                driftMode: true,
                errorCode: "PARITY_DRIFT_ERROR",
                action: driftCheck.action,
                errors: driftCheck.errors,
                baselineHash,
                nextStateHash: baselineHash,
              },
              400,
            );
          }
        }

        const validation = validateActionArgs(actionName, rawArgs);

        console.log(
          JSON.stringify({
            message: "action_validated",
            action: actionName,
            valid: validation.valid,
            errorCount: validation.errors.length,
          }),
        );

        if (!validation.valid) {
          return jsonResponse(
            {
              ok: false,
              valid: false,
              action: validation.action,
              normalizedArgs: validation.normalizedArgs,
              errors: validation.errors,
              baselineHash,
              nextStateHash: baselineHash,
            },
            422,
          );
        }

        const outcome = executeAction(initialState, actionName, validation.normalizedArgs);
        return jsonResponse(
          {
            ok: outcome.ok,
            valid: true,
            action: validation.action,
            normalizedArgs: validation.normalizedArgs,
            errors: outcome.ok
              ? []
              : [
                  {
                    field: "_domain",
                    code: "DOMAIN_ERROR",
                    message: outcome.error ?? "Domain execution failed.",
                  },
                ],
            baselineHash,
            nextStateHash: outcome.hash,
          },
          outcome.ok ? 200 : 422,
        );
      }

      if (url.pathname.startsWith("/api/")) {
        const isKnownRoute =
          url.pathname === "/api/schema" || url.pathname === "/api/validate-action";
        const status = isKnownRoute ? 405 : 404;
        const extraHeaders =
          url.pathname === "/api/schema"
            ? { Allow: "GET, HEAD" }
            : url.pathname === "/api/validate-action"
              ? { Allow: "POST" }
              : undefined;
        return jsonResponse(
          {
            ok: false,
            error: `Unsupported route ${request.method} ${url.pathname}.`,
          },
          status,
          extraHeaders,
          request.method === "HEAD",
        );
      }

      const assetResponse = await env.ASSETS.fetch(request);
      const headers = applySecurityHeaders(assetResponse.headers);
      headers.set("Cache-Control", "no-cache");
      return new Response(request.method === "HEAD" ? null : assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          message: "worker_unhandled_error",
          method: request.method,
          path: url.pathname,
          error: message,
        }),
      );
      return jsonResponse({ ok: false, error: "Internal server error." }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
