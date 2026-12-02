import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ACTION_DEFINITIONS,
  ACTION_NAMES,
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
} from "../public/lib/canonical-schema.js";
import worker from "../src/worker.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

describe("ACTION_DEFINITIONS single-source schema", () => {
  it("defines all five actions including conditional escalate_incident with rich field metadata", () => {
    assert.deepEqual(ACTION_NAMES, [
      "add_item",
      "update_priority",
      "assign_owner",
      "archive_completed",
      "escalate_incident",
    ]);

    for (const name of ACTION_NAMES) {
      const def = ACTION_DEFINITIONS[name];
      assert.equal(def.name, name);
      assert.ok(def.label.length > 0);
      assert.ok(def.description.length > 0);
      assert.ok(Array.isArray(def.fields) && def.fields.length > 0);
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

  it("deriveWebMcpTools() emits valid JSON Schema objects including if/then for all 5 actions", () => {
    const tools = deriveWebMcpTools();
    const rootSchema = deriveJsonSchema();

    assert.equal(tools.length, 5);
    assert.equal(rootSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.ok(rootSchema.$defs && typeof rootSchema.$defs === "object");

    for (const tool of tools) {
      assert.ok(ACTION_NAMES.includes(tool.name));
      assert.ok(typeof tool.description === "string" && tool.description.length > 0);
      assert.equal(tool.inputSchema.type, "object");
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.ok(tool.inputSchema.properties && typeof tool.inputSchema.properties === "object");
      assert.ok(Array.isArray(tool.inputSchema.required));

      const def = ACTION_DEFINITIONS[tool.name];
      for (const field of def.fields) {
        const prop = tool.inputSchema.properties[field.name];
        assert.ok(prop, `Missing property ${field.name} on ${tool.name}`);
        assert.equal(prop.type, field.type);
        assert.equal(prop.description, field.description);
        if (field.required) {
          assert.ok(tool.inputSchema.required.includes(field.name));
        } else {
          assert.ok(!tool.inputSchema.required.includes(field.name));
        }
        if (field.enum) {
          assert.deepEqual(prop.enum, [...field.enum]);
        }
        if (typeof field.minLength === "number" && field.minLength > 0) {
          assert.equal(prop.minLength, field.minLength);
        }
        if (typeof field.minimum === "number") {
          assert.equal(prop.minimum, field.minimum);
        }
        if (typeof field.maximum === "number") {
          assert.equal(prop.maximum, field.maximum);
        }
      }

      // Single-source check: $defs[tool.name] matches tool.inputSchema structurally
      assert.deepEqual(rootSchema.$defs[tool.name], tool.inputSchema);
      const standalone = deriveJsonSchema(tool.name);
      assert.equal(standalone.$schema, "https://json-schema.org/draft/2020-12/schema");
      assert.deepEqual(standalone.properties, tool.inputSchema.properties);
    }

    const escalateSchema = deriveJsonSchema("escalate_incident");
    assert.deepEqual(escalateSchema.if, {
      properties: { severity: { const: "critical" } },
      required: ["severity"],
    });
    assert.deepEqual(escalateSchema.then, {
      required: ["pager_channel", "sla_minutes"],
    });
  });
});

describe("DOM FormData vs WebMCP JSON state hash parity", () => {
  it("produces byte-identical hashState across all 4 actions via FormData and raw JSON", () => {
    const scenarios = [
      {
        action: "add_item",
        formEntries: [
          ["title", "  Audit CSP frame-ancestors  "],
          ["priority", "high"],
          ["owner", "alex"],
        ],
        jsonArgs: {
          owner: "alex",
          priority: "high",
          title: "Audit CSP frame-ancestors",
        },
      },
      {
        action: "update_priority",
        formEntries: [
          ["id", "TASK-001"],
          ["priority", "critical"],
          ["status", ""], // optional select left at keep current
        ],
        jsonArgs: {
          priority: "critical",
          id: "TASK-001",
        },
      },
      {
        action: "assign_owner",
        formEntries: [
          ["id", "TASK-002"],
          ["owner", "priya"],
          ["note", ""],
        ],
        jsonArgs: {
          id: "TASK-002",
          owner: "priya",
        },
      },
      {
        action: "archive_completed",
        formEntries: [
          ["confirm", "on"],
          ["reason", ""],
        ],
        jsonArgs: {
          confirm: true,
        },
      },
    ];

    let domState = createInitialState();
    let toolState = createInitialState();
    assert.equal(hashState(domState), hashState(toolState));

    for (const step of scenarios) {
      const fd = new FormData();
      for (const [k, v] of step.formEntries) {
        fd.append(k, v);
      }
      const domArgs = coerceFormData(step.action, fd);
      domState = reduceState(domState, step.action, domArgs);
      toolState = reduceState(toolState, step.action, step.jsonArgs);

      assert.equal(
        hashState(domState),
        hashState(toolState),
        `Hash mismatch after ${step.action}`,
      );
      assert.equal(canonicalJson(domState), canonicalJson(toolState));
    }

    assert.equal(domState.appliedCount, 4);
    assert.equal(domState.archivedCount, 1);
    assert.equal(domState.items.length, 3);
  });

  it("never mutates input state in reduceState", () => {
    const initial = createInitialState();
    const initialHash = hashState(initial);

    const next = reduceState(initial, "add_item", {
      title: "Pure reducer check",
      priority: "low",
      owner: "sam",
    });

    assert.equal(hashState(initial), initialHash);
    assert.equal(initial.items.length, 3);
    assert.equal(next.items.length, 4);
    assert.notEqual(hashState(next), initialHash);
  });
});

describe("Symmetric validation and error parity", () => {
  it("rejects invalid enums, missing required fields, and short strings identically", () => {
    // Missing required fields in both FormData and JSON
    const missingFd = new FormData();
    missingFd.append("title", "");
    missingFd.append("priority", "medium");
    missingFd.append("owner", "");

    const domMissing = validateActionArgs("add_item", coerceFormData("add_item", missingFd));
    const jsonMissing = validateActionArgs("add_item", {
      priority: "medium",
    });

    assert.equal(domMissing.valid, false);
    assert.equal(jsonMissing.valid, false);
    assert.deepEqual(
      domMissing.errors.map((e) => `${e.field}:${e.code}`),
      jsonMissing.errors.map((e) => `${e.field}:${e.code}`),
    );
    assert.deepEqual(
      domMissing.errors.map((e) => `${e.field}:${e.code}`),
      ["title:REQUIRED", "owner:REQUIRED"],
    );

    // Invalid enum and minLength violations
    const badEnumFd = new FormData();
    badEnumFd.append("title", "ab");
    badEnumFd.append("priority", "urgent");
    badEnumFd.append("owner", "x");

    const domInvalid = validateActionArgs("add_item", coerceFormData("add_item", badEnumFd));
    const jsonInvalid = validateActionArgs("add_item", {
      title: "ab",
      priority: "urgent",
      owner: "x",
    });

    assert.equal(domInvalid.valid, false);
    assert.equal(jsonInvalid.valid, false);
    assert.deepEqual(domInvalid.errors, jsonInvalid.errors);
    assert.deepEqual(
      jsonInvalid.errors.map((e) => `${e.field}:${e.code}`),
      ["title:MIN_LENGTH", "priority:INVALID_ENUM", "owner:MIN_LENGTH"],
    );
  });

  it("rejects unchecked archive confirmation and unknown fields/tasks", () => {
    const uncheckedFd = new FormData();
    const domUnchecked = validateActionArgs("archive_completed", coerceFormData("archive_completed", uncheckedFd));
    const jsonUnchecked = validateActionArgs("archive_completed", { confirm: false });

    assert.equal(domUnchecked.valid, false);
    assert.equal(jsonUnchecked.valid, false);
    assert.deepEqual(domUnchecked.errors, jsonUnchecked.errors);
    assert.equal(jsonUnchecked.errors[0].code, "MUST_BE_TRUE");

    const extraField = validateActionArgs("add_item", {
      title: "Valid task",
      priority: "low",
      owner: "alex",
      extra: "unexpected",
    });
    assert.equal(extraField.valid, false);
    assert.equal(extraField.errors[0].code, "INVALID_ARGS");

    const missingTaskOutcome = executeAction(createInitialState(), "update_priority", {
      id: "TASK-999",
      priority: "high",
    });
    assert.equal(missingTaskOutcome.ok, false);
    assert.match(missingTaskOutcome.error ?? "", /TASK-999/);
  });

  it("enforces escalate_incident conditional if/then rules and integer 5..60 SLA parity", () => {
    // Critical without pager_channel or sla_minutes must fail identically on DOM FormData & JSON
    const critMissingFd = new FormData();
    critMissingFd.append("id", "TASK-001");
    critMissingFd.append("severity", "critical");
    critMissingFd.append("pager_channel", "");
    critMissingFd.append("sla_minutes", "");
    critMissingFd.append("summary", "Primary edge returning 502");

    const domCritMissing = validateActionArgs(
      "escalate_incident",
      coerceFormData("escalate_incident", critMissingFd),
    );
    const jsonCritMissing = validateActionArgs("escalate_incident", {
      id: "TASK-001",
      severity: "critical",
      summary: "Primary edge returning 502",
    });
    assert.equal(domCritMissing.valid, false);
    assert.equal(jsonCritMissing.valid, false);
    assert.deepEqual(domCritMissing.errors, jsonCritMissing.errors);
    assert.deepEqual(
      jsonCritMissing.errors.map((e) => `${e.field}:${e.code}`),
      ["pager_channel:CONDITIONAL_REQUIRED", "sla_minutes:CONDITIONAL_REQUIRED"],
    );

    // Out-of-range and non-integer sla_minutes rejected
    const badRange = validateActionArgs("escalate_incident", {
      id: "TASK-001",
      severity: "critical",
      pager_channel: "#sev1-oncall",
      sla_minutes: 3,
      summary: "SLA too short",
    });
    assert.equal(badRange.valid, false);
    assert.equal(badRange.errors[0].code, "MIN_VALUE");

    const badFloat = validateActionArgs("escalate_incident", {
      id: "TASK-001",
      severity: "critical",
      pager_channel: "#sev1-oncall",
      sla_minutes: 15.5,
      summary: "Non-integer SLA",
    });
    assert.equal(badFloat.valid, false);
    assert.equal(badFloat.errors[0].code, "INVALID_TYPE");

    // Non-critical allows omitting pager_channel and sla_minutes cleanly
    const highValid = executeAction(createInitialState(), "escalate_incident", {
      id: "TASK-001",
      severity: "high",
      summary: "Elevated latency observed",
    });
    assert.equal(highValid.ok, true);

    // Full critical escalation produces byte-identical hash across FormData and JSON
    const critValidFd = new FormData();
    critValidFd.append("id", "TASK-001");
    critValidFd.append("severity", "critical");
    critValidFd.append("pager_channel", "#sev1-oncall");
    critValidFd.append("sla_minutes", "15");
    critValidFd.append("summary", "Edge worker returning 502");

    const domRes = executeAction(
      createInitialState(),
      "escalate_incident",
      coerceFormData("escalate_incident", critValidFd),
    );
    const jsonRes = executeAction(createInitialState(), "escalate_incident", {
      id: "TASK-001",
      severity: "critical",
      pager_channel: "#sev1-oncall",
      sla_minutes: 15,
      summary: "Edge worker returning 502",
    });
    assert.equal(domRes.ok, true);
    assert.equal(jsonRes.ok, true);
    assert.equal(domRes.hash, jsonRes.hash);
  });

  it("rejects whitespace-only strings symmetrically across FormData and JSON", () => {
    const wsFd = new FormData();
    wsFd.append("title", "   ");
    wsFd.append("priority", "high");
    wsFd.append("owner", "  ");

    const domWs = validateActionArgs("add_item", coerceFormData("add_item", wsFd));
    const jsonWs = validateActionArgs("add_item", {
      title: "   ",
      priority: "high",
      owner: "  ",
    });
    assert.equal(domWs.valid, false);
    assert.equal(jsonWs.valid, false);
    assert.deepEqual(domWs.errors, jsonWs.errors);
    assert.deepEqual(
      jsonWs.errors.map((e) => `${e.field}:${e.code}`),
      ["title:REQUIRED", "owner:REQUIRED"],
    );
  });

  it("anchors regex patterns consistently with HTML5 full-string matching", () => {
    const anchored = new RegExp(anchorPattern("TASK-\\d{3}"));
    assert.equal(anchored.test("TASK-001"), true);
    assert.equal(anchored.test("prefix-TASK-001-suffix"), false);

    const badChannel = validateActionArgs("escalate_incident", {
      id: "TASK-001",
      severity: "critical",
      pager_channel: "noise #sev1-oncall noise",
      sla_minutes: 15,
      summary: "Channel contains extra tokens",
    });
    assert.equal(badChannel.valid, false);
    assert.equal(badChannel.errors[0].field, "pager_channel");
    assert.equal(badChannel.errors[0].code, "PATTERN");
  });

  it("detects schema drift when UI-only enum 'urgent' diverges from canonical schema", () => {
    const driftedArgs = {
      title: "Drifted UI urgent escalation",
      priority: "urgent",
      owner: "alex",
    };
    const canonicalCheck = validateActionArgs("add_item", driftedArgs);
    assert.equal(canonicalCheck.valid, false);
    assert.deepEqual(
      canonicalCheck.errors.map((e) => `${e.field}:${e.code}`),
      ["priority:INVALID_ENUM"],
    );
  });
});

describe("Cloudflare Edge Worker endpoints", () => {
  const mockEnv = /** @type {any} */ ({
    ASSETS: {
      async fetch() {
        return new Response("<!doctype html><title>Canonical Multimodal UI</title>", {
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
      assert.equal(res.headers.get("X-Frame-Options"), null);
      assert.equal(res.headers.get("Cache-Control"), "no-cache");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("serves GET and HEAD /api/schema with actions, jsonSchema, webMcpTools, and Cache-Control: no-store", async () => {
    const res = await worker.fetch(new Request("https://example.workers.dev/api/schema"), mockEnv);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("X-Frame-Options"), null);
    const body = await res.json();
    assert.ok(body.actions.add_item);
    assert.ok(body.actions.escalate_incident);
    assert.ok(body.jsonSchema.$defs.archive_completed);
    assert.ok(body.jsonSchema.$defs.escalate_incident.if);
    assert.equal(body.webMcpTools.length, 5);

    const headSchemaRes = await worker.fetch(
      new Request("https://example.workers.dev/api/schema", { method: "HEAD" }),
      mockEnv,
    );
    assert.equal(headSchemaRes.status, 200);
    assert.equal(await headSchemaRes.text(), "");

    const headRootRes = await worker.fetch(
      new Request("https://example.workers.dev/", { method: "HEAD" }),
      mockEnv,
    );
    assert.equal(headRootRes.status, 200);
    assert.equal(await headRootRes.text(), "");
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

  it("keeps public/index.html free of static SVG text, hardcoded schema copies, and unsafe target=_blank links", () => {
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    assert.equal(/<svg[\s\S]*?<text[\s>]/i.test(html), false, "No static <svg><text> diagrams allowed");
    assert.ok(
      html.includes('id="blueprint-schema-source"'),
      "Expected dynamic #blueprint-schema-source element in index.html",
    );
    assert.equal(
      html.includes("Complete ACTION_DEFINITIONS Entries (verbatim"),
      false,
      "Hardcoded 100-line ACTION_DEFINITIONS copy must be removed from index.html",
    );

    const blankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/gi) || [];
    for (const tag of blankLinks) {
      assert.ok(
        /\brel="noopener noreferrer"/i.test(tag),
        `External link missing rel="noopener noreferrer": ${tag}`,
      );
    }
  });

  it("validates POST /api/validate-action symmetrically with 200 and 422", async () => {
    const validRes = await worker.fetch(
      new Request("https://example.workers.dev/api/validate-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_item",
          args: { title: "Edge check", priority: "high", owner: "alex" },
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
          action: "add_item",
          args: { title: "x", priority: "urgent", owner: "" },
        }),
      }),
      mockEnv,
    );
    assert.equal(invalidRes.status, 422);
    const invalidBody = await invalidRes.json();
    assert.equal(invalidBody.valid, false);
    assert.equal(invalidBody.errors.length, 3);
  });
});
