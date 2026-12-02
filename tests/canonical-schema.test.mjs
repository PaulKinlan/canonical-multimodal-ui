import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ACTION_DEFINITIONS,
  ACTION_NAMES,
  AGENT_PRESETS,
  DRIFT_SPECS,
  anchorPattern,
  canonicalJson,
  coerceFormData,
  createInitialState,
  deriveJsonSchema,
  deriveWebMcpTools,
  executeAction,
  hashState,
  reduceState,
  validateActionArgs,
  validateDriftedAgentCall,
} from "../public/lib/canonical-schema.js";
import worker from "../src/worker.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

describe("Harbour Goods ACTION_DEFINITIONS single-source schema", () => {
  it("defines all three self-service order actions and three customer agent presets", () => {
    assert.deepEqual(ACTION_NAMES, [
      "request_refund",
      "exchange_size",
      "report_delivery_issue",
    ]);
    assert.equal(AGENT_PRESETS.length, 3);

    for (const name of ACTION_NAMES) {
      const def = ACTION_DEFINITIONS[name];
      assert.equal(def.name, name);
      assert.ok(def.label.length > 0);
      assert.ok(def.description.length > 0);
      assert.ok(Array.isArray(def.fields) && def.fields.length > 0);
      assert.ok(DRIFT_SPECS[name], `Missing DRIFT_SPECS entry for ${name}`);
      for (const field of def.fields) {
        assert.ok(field.name);
        assert.ok(field.label);
        assert.ok(
          field.type === "string" || field.type === "boolean" || field.type === "integer",
        );
        assert.equal(typeof field.required, "boolean");
        assert.ok(field.description.length > 0);
      }
    }
  });

  it("deriveWebMcpTools() emits valid Draft 2020-12 JSON Schema including if/then and allOf rules", () => {
    const tools = deriveWebMcpTools();
    const rootSchema = deriveJsonSchema();

    assert.equal(tools.length, 3);
    assert.equal(rootSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.ok(rootSchema.$defs && typeof rootSchema.$defs === "object");

    for (const tool of tools) {
      assert.ok(ACTION_NAMES.includes(tool.name));
      assert.equal(tool.inputSchema.type, "object");
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.deepEqual(rootSchema.$defs[tool.name], tool.inputSchema);

      const standalone = deriveJsonSchema(tool.name);
      assert.equal(standalone.$schema, "https://json-schema.org/draft/2020-12/schema");
      assert.deepEqual(standalone.properties, tool.inputSchema.properties);
    }

    const refundSchema = deriveJsonSchema("request_refund");
    assert.deepEqual(refundSchema.if, {
      properties: { reason: { const: "damaged" } },
      required: ["reason"],
    });
    assert.deepEqual(refundSchema.then, {
      required: ["damageNote", "receiptPhotoId"],
    });

    const deliverySchema = deriveJsonSchema("report_delivery_issue");
    assert.ok(Array.isArray(deliverySchema.allOf) && deliverySchema.allOf.length === 2);
  });
});

describe("Order #HG-4821 DOM FormData vs WebMCP JSON state hash parity", () => {
  it("produces byte-identical hashState and updates order status across all 3 actions", () => {
    const scenarios = [
      {
        action: "request_refund",
        expectedStatus: "Return Approved",
        formEntries: [
          ["orderId", " HG-4821 "],
          ["itemSku", "HG-JKT-M"],
          ["reason", "damaged"],
          ["damageNote", "Waterproof seam zip split along left pocket"],
          ["receiptPhotoId", "PHOTO-4821"],
          ["refundMethod", "original_payment"],
        ],
        jsonArgs: {
          orderId: "HG-4821",
          itemSku: "HG-JKT-M",
          reason: "damaged",
          damageNote: "Waterproof seam zip split along left pocket",
          receiptPhotoId: "PHOTO-4821",
          refundMethod: "original_payment",
        },
      },
      {
        action: "exchange_size",
        expectedStatus: "Exchange Queued",
        formEntries: [
          ["orderId", "HG-4821"],
          ["itemSku", "HG-BNI-M"],
          ["newSize", "L"],
          ["shippingSpeed", "standard_free"],
          ["fitNote", "Medium fits snug; swapping to Large"],
        ],
        jsonArgs: {
          orderId: "HG-4821",
          itemSku: "HG-BNI-M",
          newSize: "L",
          shippingSpeed: "standard_free",
          fitNote: "Medium fits snug; swapping to Large",
        },
      },
      {
        action: "report_delivery_issue",
        expectedStatus: "Escalated #INC-402",
        formEntries: [
          ["orderId", "HG-4821"],
          ["issueType", "missing_parcel"],
          ["carrierRef", "RM-884210"],
          ["priority", "urgent"],
          ["slaHours", "4"],
          ["summary", "Parcel marked delivered at porch but never arrived at address"],
        ],
        jsonArgs: {
          orderId: "HG-4821",
          issueType: "missing_parcel",
          carrierRef: "RM-884210",
          priority: "urgent",
          slaHours: 4,
          summary: "Parcel marked delivered at porch but never arrived at address",
        },
      },
    ];

    let domState = createInitialState();
    let toolState = createInitialState();
    assert.equal(domState.orderId, "HG-4821");
    assert.equal(domState.status, "Delivered");
    assert.equal(domState.items.length, 2);
    assert.equal(hashState(domState), hashState(toolState));

    for (const step of scenarios) {
      const fd = new FormData();
      for (const [k, v] of step.formEntries) {
        fd.append(k, v);
      }
      const domArgs = coerceFormData(step.action, fd);
      domState = reduceState(domState, step.action, domArgs);
      toolState = reduceState(toolState, step.action, step.jsonArgs);

      assert.equal(domState.status, step.expectedStatus);
      assert.equal(hashState(domState), hashState(toolState), `Hash mismatch after ${step.action}`);
      assert.equal(canonicalJson(domState), canonicalJson(toolState));
    }

    assert.equal(domState.appliedCount, 3);
    assert.equal(domState.records.length, 3);
  });

  it("omits hidden conditional FormData fields so non-damaged refunds match JSON calls identically", () => {
    const fd = new FormData();
    fd.append("orderId", "HG-4821");
    fd.append("itemSku", "HG-BNI-M");
    fd.append("reason", "changed_mind");
    fd.append("damageNote", "Stale default that should be ignored when hidden");
    fd.append("receiptPhotoId", "PHOTO-9999");
    fd.append("refundMethod", "store_credit");

    const domArgs = coerceFormData("request_refund", fd);
    assert.equal("damageNote" in domArgs, false);
    assert.equal("receiptPhotoId" in domArgs, false);

    const domOutcome = executeAction(createInitialState(), "request_refund", domArgs);
    const jsonOutcome = executeAction(createInitialState(), "request_refund", {
      orderId: "HG-4821",
      itemSku: "HG-BNI-M",
      reason: "changed_mind",
      refundMethod: "store_credit",
    });

    assert.equal(domOutcome.ok, true);
    assert.equal(jsonOutcome.ok, true);
    assert.equal(domOutcome.hash, jsonOutcome.hash);
  });

  it("never mutates input state in reduceState", () => {
    const initial = createInitialState();
    const initialHash = hashState(initial);

    const next = reduceState(initial, "exchange_size", AGENT_PRESETS[1].args);
    assert.equal(hashState(initial), initialHash);
    assert.equal(initial.status, "Delivered");
    assert.equal(next.status, "Exchange Queued");
    assert.notEqual(hashState(next), initialHash);
  });
});

describe("Symmetric validation, conditional rules, and Parity Drift simulation", () => {
  it("enforces conditional damageNote and receiptPhotoId when reason is damaged", () => {
    const fd = new FormData();
    fd.append("orderId", "HG-4821");
    fd.append("itemSku", "HG-JKT-M");
    fd.append("reason", "damaged");
    fd.append("damageNote", "");
    fd.append("receiptPhotoId", "");
    fd.append("refundMethod", "original_payment");

    const domCheck = validateActionArgs("request_refund", coerceFormData("request_refund", fd));
    const jsonCheck = validateActionArgs("request_refund", {
      orderId: "HG-4821",
      itemSku: "HG-JKT-M",
      reason: "damaged",
      refundMethod: "original_payment",
    });

    assert.equal(domCheck.valid, false);
    assert.equal(jsonCheck.valid, false);
    assert.deepEqual(domCheck.errors, jsonCheck.errors);
    assert.deepEqual(
      jsonCheck.errors.map((e) => `${e.field}:${e.code}`),
      ["damageNote:CONDITIONAL_REQUIRED", "receiptPhotoId:CONDITIONAL_REQUIRED"],
    );
  });

  it("enforces conditional carrierRef and integer slaHours (1..24) on report_delivery_issue", () => {
    const missingCond = validateActionArgs("report_delivery_issue", {
      orderId: "HG-4821",
      issueType: "missing_parcel",
      priority: "urgent",
      summary: "Parcel never arrived at doorstep",
    });
    assert.equal(missingCond.valid, false);
    assert.deepEqual(
      missingCond.errors.map((e) => `${e.field}:${e.code}`),
      ["carrierRef:CONDITIONAL_REQUIRED", "slaHours:CONDITIONAL_REQUIRED"],
    );

    const badSla = validateActionArgs("report_delivery_issue", {
      orderId: "HG-4821",
      issueType: "damaged_parcel",
      priority: "urgent",
      slaHours: 48,
      summary: "Outer carton arrived soaked",
    });
    assert.equal(badSla.valid, false);
    assert.equal(badSla.errors[0].code, "MAX_VALUE");

    const standardValid = executeAction(createInitialState(), "report_delivery_issue", {
      orderId: "HG-4821",
      issueType: "damaged_parcel",
      priority: "standard",
      summary: "Outer carton crushed during transit",
    });
    assert.equal(standardValid.ok, true);
    assert.equal(standardValid.state.status, "Escalated #INC-402");
  });

  it("rejects whitespace-only strings and unknown orders symmetrically", () => {
    const wsCheck = validateActionArgs("report_delivery_issue", {
      orderId: "HG-4821",
      issueType: "damaged_parcel",
      priority: "standard",
      summary: "     ",
    });
    assert.equal(wsCheck.valid, false);
    assert.equal(wsCheck.errors[0].code, "REQUIRED");

    const wrongOrder = executeAction(createInitialState(), "exchange_size", {
      orderId: "HG-9999",
      itemSku: "HG-BNI-M",
      newSize: "L",
      shippingSpeed: "standard_free",
    });
    assert.equal(wrongOrder.ok, false);
    assert.match(wrongOrder.error ?? "", /HG-9999/);
  });

  it("anchors regex patterns consistently with HTML5 full-string matching", () => {
    const anchored = new RegExp(anchorPattern("HG-\\d{4,}"));
    assert.equal(anchored.test("HG-4821"), true);
    assert.equal(anchored.test("prefix-HG-4821-suffix"), false);

    const badPhoto = validateActionArgs("request_refund", {
      orderId: "HG-4821",
      itemSku: "HG-JKT-M",
      reason: "damaged",
      damageNote: "Broken seam zip",
      receiptPhotoId: "noise PHOTO-4821 noise",
      refundMethod: "original_payment",
    });
    assert.equal(badPhoto.valid, false);
    assert.equal(badPhoto.errors[0].field, "receiptPhotoId");
    assert.equal(badPhoto.errors[0].code, "PATTERN");
  });

  it("reports PARITY_DRIFT_ERROR when decoupled agent sends stale v1 fields against drifted UI v2", () => {
    const refundDrift = validateDriftedAgentCall("request_refund", AGENT_PRESETS[0].args);
    assert.equal(refundDrift.valid, false);
    assert.ok(refundDrift.errors.some((e) => e.code === "PARITY_DRIFT_ERROR" && e.field === "reason"));
    assert.ok(refundDrift.errors.some((e) => e.code === "PARITY_DRIFT_ERROR" && e.field === "returnReason"));

    const exchangeDrift = validateDriftedAgentCall("exchange_size", AGENT_PRESETS[1].args);
    assert.equal(exchangeDrift.valid, false);
    assert.ok(exchangeDrift.errors.some((e) => e.code === "PARITY_DRIFT_ERROR" && e.field === "newSize"));

    const deliveryDrift = validateDriftedAgentCall("report_delivery_issue", AGENT_PRESETS[2].args);
    assert.equal(deliveryDrift.valid, false);
    assert.ok(deliveryDrift.errors.some((e) => e.code === "PARITY_DRIFT_ERROR" && e.field === "carrierRef"));
  });
});

describe("Cloudflare Edge Worker endpoints", () => {
  const mockEnv = /** @type {any} */ ({
    ASSETS: {
      async fetch() {
        return new Response("<!doctype html><title>Harbour Goods</title>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      },
    },
  });

  it("serves static assets with CSP frame-ancestors, Cache-Control: no-cache, and no X-Frame-Options", async () => {
    const paths = [
      "/",
      "/index.html",
      "/styles.css",
      "/app.js",
      "/lib/canonical-schema.js",
      "/lib/syntax-highlight.js",
    ];
    for (const pathname of paths) {
      const res = await worker.fetch(new Request(`https://example.workers.dev${pathname}`), mockEnv);
      assert.equal(res.status, 200, `Expected 200 for ${pathname}`);
      const csp = res.headers.get("Content-Security-Policy") ?? "";
      assert.match(
        csp,
        /frame-ancestors 'self' https:\/\/aifoc\.us https:\/\/\*\.aifoc\.us http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*/,
      );
      assert.equal(csp.includes("unsafe-inline"), false);
      assert.equal(res.headers.get("X-Frame-Options"), null);
      assert.equal(res.headers.get("Cache-Control"), "no-cache");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("serves GET and HEAD /api/schema with Harbour Goods actions, jsonSchema, webMcpTools, and driftSpecs", async () => {
    const res = await worker.fetch(new Request("https://example.workers.dev/api/schema"), mockEnv);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    const body = await res.json();
    assert.ok(body.actions.request_refund);
    assert.ok(body.actions.exchange_size);
    assert.ok(body.actions.report_delivery_issue);
    assert.ok(body.jsonSchema.$defs.request_refund.if);
    assert.equal(body.webMcpTools.length, 3);
    assert.ok(body.driftSpecs.request_refund);

    const headSchemaRes = await worker.fetch(
      new Request("https://example.workers.dev/api/schema", { method: "HEAD" }),
      mockEnv,
    );
    assert.equal(headSchemaRes.status, 200);
    assert.equal(await headSchemaRes.text(), "");
  });

  it("validates POST /api/validate-action with 200, 422, and 400 PARITY_DRIFT_ERROR", async () => {
    const validRes = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_refund",
          args: AGENT_PRESETS[0].args,
        }),
      }),
      mockEnv,
    );
    assert.equal(validRes.status, 200);
    const validBody = await validRes.json();
    assert.equal(validBody.valid, true);
    assert.equal(validBody.ok, true);
    assert.match(validBody.nextStateHash, /^fnv1a64:[0-9a-f]{16}$/);

    const invalidRes = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_refund",
          args: {
            orderId: "HG-4821",
            itemSku: "HG-JKT-M",
            reason: "damaged",
            refundMethod: "original_payment",
          },
        }),
      }),
      mockEnv,
    );
    assert.equal(invalidRes.status, 422);
    const invalidBody = await invalidRes.json();
    assert.equal(invalidBody.valid, false);
    assert.equal(invalidBody.errors.length, 2);

    const driftRes = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_refund",
          args: AGENT_PRESETS[0].args,
          driftMode: true,
        }),
      }),
      mockEnv,
    );
    assert.equal(driftRes.status, 400);
    const driftBody = await driftRes.json();
    assert.equal(driftBody.errorCode, "PARITY_DRIFT_ERROR");
    assert.ok(driftBody.errors.some((e) => e.code === "PARITY_DRIFT_ERROR"));
  });

  it("handles malformed JSON (400), oversized payloads (413), and unsupported API methods (405)", async () => {
    const badJson = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
      mockEnv,
    );
    assert.equal(badJson.status, 400);

    const oversized = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": "100000" },
        body: "{}",
      }),
      mockEnv,
    );
    assert.equal(oversized.status, 413);

    const unsupported = await worker.fetch(
      new Request("https://example.workers.dev/api/schema", { method: "DELETE" }),
      mockEnv,
    );
    assert.equal(unsupported.status, 405);
    assert.equal(unsupported.headers.get("Allow"), "GET, HEAD");
  });
});

describe("Portal markup, CSS, and tone invariants", () => {
  it("keeps index.html & styles.css compliant with layout, glossary, external links, and non-anthropomorphic tone", () => {
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    const css = fs.readFileSync(path.join(root, "public/styles.css"), "utf8");

    assert.equal(/<svg[\s\S]*?<text[\s>]/i.test(html), false, "No static <svg><text> diagrams allowed");
    assert.ok(html.includes('id="blueprint-schema-source"'));

    // Collapsible glossary-panel inside #live-demo
    const liveDemoMatch = html.match(/<section id="live-demo"[\s\S]*?<\/section>\s*<!-- Architecture Diagram -->/);
    assert.ok(liveDemoMatch, "Expected #live-demo section");
    assert.ok(
      liveDemoMatch[0].includes('<details class="glossary-panel">'),
      "Expected collapsible <details class=\"glossary-panel\"> inside #live-demo",
    );

    // External links have target="_blank" rel="noopener noreferrer"
    const blankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/gi) || [];
    assert.ok(blankLinks.length > 0);
    for (const tag of blankLinks) {
      assert.ok(
        /\brel="noopener noreferrer"/i.test(tag),
        `External link missing rel="noopener noreferrer": ${tag}`,
      );
    }

    // CSS invariants
    assert.equal(/overflow-wrap\s*:\s*anywhere/i.test(css), false, "No overflow-wrap: anywhere allowed");
    assert.equal(/word-break\s*:\s*break-all/i.test(css), false, "No word-break: break-all allowed");
    assert.ok(/th\s*\{\s*white-space:\s*nowrap;?\s*\}/i.test(css), "Expected th { white-space: nowrap }");
    assert.ok(css.includes(".table-wrap"), "Expected .table-wrap in CSS");
    assert.ok(css.includes("@container arch-diagram (min-width: 960px)"), "Expected @container arch-diagram (min-width: 960px)");
    assert.ok(css.includes("#1c1a17"), "Expected dark mode #1c1a17");

    // Zero anthropomorphizing banned words across source files
    const bannedRe = /\b(thinks|believes|knows|understands|wants|learns|remembers)\b/i;
    const sourceFiles = [
      "public/index.html",
      "public/styles.css",
      "public/app.js",
      "public/lib/canonical-schema.js",
      "public/lib/syntax-highlight.js",
      "src/worker.ts",
    ];
    for (const rel of sourceFiles) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(bannedRe.test(content), false, `Banned anthropomorphizing term found in ${rel}`);
    }
  });
});
