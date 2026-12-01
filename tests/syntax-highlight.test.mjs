import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectLanguage,
  highlightElement,
  tokenizeCode,
} from "../public/lib/syntax-highlight.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

describe("CSP-safe syntax highlighter", () => {
  it("tokenizes JS + HTML setup snippets losslessly without misparsing comparisons", () => {
    const sample = [
      "<!-- 1. Page HTML Setup (public/index.html) -->",
      '<button type="button" commandfor="reset-board-dialog" command="show-modal">Reset</button>',
      "// Comparison must not misparse as an HTML tag",
      "const ok = count < maxItems && minLength >= 3;",
      'const outcome = executeAction(state, "add_item", args);',
    ].join("\n");

    assert.equal(detectLanguage(sample), "js");
    const tokens = tokenizeCode(sample, "js");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has("cm"), "Expected comments highlighted");
    assert.ok(types.has("tag"), "Expected HTML tags highlighted");
    assert.ok(types.has("attr"), "Expected HTML attributes highlighted");
    assert.ok(types.has("str"), "Expected strings highlighted");
    assert.ok(types.has("kw"), "Expected JS keywords highlighted");
    assert.ok(types.has("num"), "Expected numbers highlighted");
    assert.ok(types.has("fn"), "Expected function calls highlighted");

    const maxItemsToken = tokens.find((t) => t.value.includes("maxItems"));
    assert.equal(maxItemsToken?.type, "plain");
  });

  it("tokenizes JSON schema and error payloads losslessly", () => {
    const sample = JSON.stringify(
      {
        action: "add_item",
        valid: false,
        errors: [{ field: "priority", code: "INVALID_ENUM" }],
        appliedCount: 2,
      },
      null,
      2,
    );

    assert.equal(detectLanguage(sample), "json");
    const tokens = tokenizeCode(sample, "json");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    assert.ok(tokens.some((t) => t.type === "key" && t.value === '"action"'));
    assert.ok(tokens.some((t) => t.type === "str" && t.value === '"add_item"'));
    assert.ok(tokens.some((t) => t.type === "deny" && t.value === '"INVALID_ENUM"'));
    assert.ok(tokens.some((t) => t.type === "num" && t.value === "2"));
    assert.ok(tokens.some((t) => t.type === "kw" && t.value === "false"));
  });

  it("tokenizes HTTP wire logs with headers, status codes, hashes, and JSON bodies losslessly", () => {
    const sample = [
      ">>> POST /api/validate-action",
      'Request Body: {"action":"add_item"}',
      "<<< HTTP 200",
      "content-type: application/json; charset=utf-8",
      "content-security-policy: default-src 'self';",
      "{",
      '  "ok": true,',
      '  "nextStateHash": "fnv1a64:0123456789abcdef"',
      "}",
      "<<< HTTP 422",
      '  "code": "REQUIRED"',
    ].join("\n");

    assert.equal(detectLanguage(sample), "wire");
    const tokens = tokenizeCode(sample, "wire");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    assert.ok(tokens.some((t) => t.type === "hdr" && t.value === ">>>"));
    assert.ok(tokens.some((t) => t.type === "kw" && t.value === "POST"));
    assert.ok(tokens.some((t) => t.type === "str" && t.value === "/api/validate-action"));
    assert.ok(tokens.some((t) => t.type === "ok" && t.value === "200"));
    assert.ok(tokens.some((t) => t.type === "deny" && t.value === "422"));
    assert.ok(tokens.some((t) => t.type === "hdr" && t.value === "content-type:"));
    assert.ok(tokens.some((t) => t.type === "key" && t.value === '"nextStateHash"'));
  });

  it("highlights DOM elements using DocumentFragment and textContent without innerHTML", () => {
    /** @type {Array<any>} */
    let replacedNodes = [];
    const mockDoc = {
      createDocumentFragment() {
        /** @type {Array<any>} */
        const children = [];
        return {
          children,
          appendChild(node) {
            children.push(node);
            return node;
          },
        };
      },
      createTextNode(data) {
        return { nodeType: 3, textContent: data };
      },
      createElement(tag) {
        return { nodeType: 1, tagName: tag.toUpperCase(), className: "", textContent: "" };
      },
    };
    const codeEl = {
      textContent: "",
      dataset: { lang: "json" },
      ownerDocument: mockDoc,
      replaceChildren(fragment) {
        replacedNodes = fragment.children;
      },
    };

    highlightElement(codeEl, '{"ok": true}');
    assert.equal(codeEl.dataset.highlighted, "true");
    assert.equal(replacedNodes.map((n) => n.textContent).join(""), '{"ok": true}');
    assert.ok(replacedNodes.some((n) => n.className === "hl-key" && n.textContent === '"ok"'));
    assert.ok(replacedNodes.some((n) => n.className === "hl-kw" && n.textContent === "true"));
  });

  it("keeps client, worker, and HTML sources free of unsafe sinks and inline handlers", () => {
    const files = [
      "public/app.js",
      "public/lib/canonical-schema.js",
      "public/lib/syntax-highlight.js",
      "src/worker.ts",
    ];
    const unsafeSinkRe =
      /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|document\.write|eval)\b|\bnew\s+Function\b|\bsrcdoc\b/;

    for (const rel of files) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(unsafeSinkRe.test(src), false, `Unsafe sink detected in ${rel}`);
    }

    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    // Strip <code>...</code> examples before checking live HTML markup for inline handlers/scripts
    const liveHtml = html.replace(/<code[\s\S]*?<\/code>/gi, "");
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(liveHtml), false, "Inline <script> found in index.html");
    assert.equal(/\son[a-z]+\s*=/i.test(liveHtml), false, "Inline on*= attribute found in index.html");
  });
});
