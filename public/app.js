import {
  ACTION_DEFINITIONS,
  ACTION_NAMES,
  canonicalJson,
  coerceFormData,
  createInitialState,
  deriveJsonSchema,
  deriveWebMcpTools,
  executeAction,
  hashState,
  validateActionArgs,
} from "./lib/canonical-schema.js";
import { highlightElement } from "./lib/syntax-highlight.js";

/**
 * @typedef {import('./lib/canonical-schema.d.ts').BoardState} BoardState
 * @typedef {import('./lib/canonical-schema.d.ts').ValidationIssue} ValidationIssue
 * @typedef {import('./lib/canonical-schema.d.ts').WebMcpToolDefinition} WebMcpToolDefinition
 * @typedef {WebMcpToolDefinition & { execute: (args: unknown) => Record<string, unknown> }} RegisteredToolDescriptor
 * @typedef {{
 *   modality: string,
 *   action: string,
 *   ok: boolean,
 *   args: unknown,
 *   beforeHash: string,
 *   afterHash: string,
 *   errors: Array<{ field: string, code: string, message: string }>
 * }} TraceEntry
 * @typedef {{
 *   method: string,
 *   path: string,
 *   status: number | string,
 *   headers: Record<string, string | null>,
 *   requestBody: unknown,
 *   responseBody: unknown
 * }} HttpWireEntry
 */

/**
 * Pure DOM element constructor using createElement and textContent.
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {Array<Node | string | null | undefined | false> | Node | string} [children]
 * @returns {HTMLElement}
 */
function createEl(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === "className") {
      node.className = String(val);
    } else if (key === "textContent") {
      node.textContent = String(val);
    } else if (key === "dataset" && typeof val === "object") {
      for (const [dKey, dVal] of Object.entries(/** @type {Record<string, unknown>} */ (val))) {
        if (dVal !== undefined && dVal !== null) {
          node.dataset[dKey] = String(dVal);
        }
      }
    } else if (val === true) {
      node.setAttribute(key, "");
    } else {
      node.setAttribute(key, String(val));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * @param {Node | null} node
 */
function clearNode(node) {
  if (!node) return;
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * @param {string} id
 * @returns {HTMLElement}
 */
function requireEl(id) {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el;
}

/**
 * @template T
 * @param {string} id
 * @param {{ new(): T }} ctor
 * @returns {T}
 */
function requireTypedEl(id, ctor) {
  const el = /** @type {unknown} */ (requireEl(id));
  if (!(el instanceof ctor)) {
    throw new Error(`Element #${id} is not an instance of ${ctor.name}`);
  }
  return el;
}

/**
 * Serialize a DOM Element tree cleanly for the inspector by walking element attributes and children.
 * @param {Element} el
 * @param {number} [depth]
 * @returns {string}
 */
function formatElementTree(el, depth = 0) {
  const indent = "  ".repeat(depth);
  const tag = el.tagName.toLowerCase();
  const attrs = Array.from(el.attributes)
    .map((a) => (a.value === "" ? a.name : `${a.name}="${a.value}"`))
    .join(" ");
  const openTag = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;

  if (el.children.length === 0) {
    const text = (el.textContent ?? "").trim();
    return text ? `${indent}${openTag}${text}</${tag}>` : `${indent}${openTag}</${tag}>`;
  }

  const childLines = Array.from(el.children).map((child) => formatElementTree(child, depth + 1));
  return `${indent}${openTag}\n${childLines.join("\n")}\n${indent}</${tag}>`;
}

/** @type {{
 *   activeHumanAction: string,
 *   activeToolName: string,
 *   domState: BoardState,
 *   toolState: BoardState,
 *   domMutations: number,
 *   toolInvocations: number,
 *   verifiedParityMatches: number,
 *   lastRejectionParity: string,
 *   schemaDriftMode: boolean,
 *   driftBreakDetected: boolean,
 *   traceEvents: TraceEntry[],
 *   httpWireLog: HttpWireEntry[],
 *   registeredTools: Map<string, RegisteredToolDescriptor>,
 *   toolAbortController: AbortController,
 *   schemaResponseCache: Record<string, unknown> | null
 * }} */
const appState = {
  activeHumanAction: ACTION_NAMES[0],
  activeToolName: ACTION_NAMES[0],
  domState: createInitialState(),
  toolState: createInitialState(),
  domMutations: 0,
  toolInvocations: 0,
  verifiedParityMatches: 0,
  lastRejectionParity: "n/a",
  schemaDriftMode: false,
  driftBreakDetected: false,
  traceEvents: [],
  httpWireLog: [],
  registeredTools: new Map(),
  toolAbortController: new AbortController(),
  schemaResponseCache: null,
};

// DOM References
const dom = {
  tabsContainer: requireEl("human-action-tabs"),
  formStage: requireEl("human-form-stage"),
  invokerSupportPill: requireEl("invoker-support-pill"),
  driftToggleBtn: requireTypedEl("drift-toggle-btn", HTMLButtonElement),
  driftWarningBanner: requireEl("drift-warning-banner"),
  submitDriftedUrgentBtn: requireTypedEl("btn-submit-drifted-urgent", HTMLButtonElement),
  nativeParityStrip: requireEl("native-parity-strip"),
  schemaPopover: requireEl("schema-popover"),
  schemaPopoverTrigger: requireTypedEl("schema-popover-trigger", HTMLButtonElement),
  popoverActionDesc: requireEl("popover-action-desc"),
  popoverActionMeta: requireEl("popover-action-meta"),
  taskBoardList: requireTypedEl("task-board-list", HTMLUListElement),
  activeTaskCount: requireEl("active-task-count"),
  archivedTaskCount: requireEl("archived-task-count"),
  webmcpRuntimePill: requireEl("webmcp-runtime-pill"),
  stickyParityBar: requireEl("sticky-parity-bar"),
  stickyDomHash: requireEl("sticky-dom-hash"),
  stickyToolHash: requireEl("sticky-tool-hash"),
  stickyHashEq: requireEl("sticky-hash-eq"),
  stickyParityStatus: requireEl("sticky-parity-status"),
  stickyDriftPill: requireEl("sticky-drift-pill"),
  parityCard: requireEl("parity-card"),
  parityStatusBadge: requireEl("parity-status-badge"),
  domStateHash: requireEl("dom-state-hash"),
  toolStateHash: requireEl("tool-state-hash"),
  hashEqSymbol: requireEl("hash-equality-symbol"),
  domActionCount: requireEl("dom-action-count"),
  toolActionCount: requireEl("tool-action-count"),
  parityMatchCount: requireEl("parity-match-count"),
  rejectionParityStatus: requireEl("rejection-parity-status"),
  toolSelect: requireTypedEl("webmcp-tool-select", HTMLSelectElement),
  toolAnnotations: requireEl("webmcp-tool-annotations"),
  argsEditor: requireTypedEl("webmcp-args-editor", HTMLTextAreaElement),
  webmcpErrorBox: requireEl("webmcp-error-box"),
  webmcpExecuteBtn: requireTypedEl("webmcp-execute-btn", HTMLButtonElement),
  edgeValidateBtn: requireTypedEl("edge-validate-btn", HTMLButtonElement),
  loadToolExampleBtn: requireTypedEl("load-tool-example-btn", HTMLButtonElement),
  copyFormToJsonBtn: requireTypedEl("copy-form-to-json-btn", HTMLButtonElement),
  traceFeed: requireTypedEl("trace-feed", HTMLOListElement),
  traceCount: requireEl("trace-count"),
  wireSchemaView: requireEl("wire-schema-view"),
  wireDomSnapshotView: requireEl("wire-dom-snapshot-view"),
  wireHttpLogView: requireEl("wire-http-log-view"),
  blueprintSchemaSource: requireEl("blueprint-schema-source"),
  tryHumanSubmitBtn: requireTypedEl("try-human-submit", HTMLButtonElement),
  tryWebMcpInvokeBtn: requireTypedEl("try-webmcp-invoke", HTMLButtonElement),
  tryValidationErrorBtn: requireTypedEl("try-validation-error", HTMLButtonElement),
  tryConditionalFalsifyBtn: requireTypedEl("try-conditional-falsify", HTMLButtonElement),
  syncToolToDomBtn: requireTypedEl("sync-tool-to-dom-btn", HTMLButtonElement),
  resetDialog: requireTypedEl("reset-board-dialog", HTMLDialogElement),
  confirmResetBtn: requireTypedEl("confirm-reset-btn", HTMLButtonElement),
};

/**
 * Configure iframe embed compact mode and ResizeObserver height bridge.
 */
function setupEmbedBridge() {
  let isFramed = false;
  try {
    isFramed = window.self !== window.top;
  } catch {
    isFramed = true;
  }
  const embedParam = new URLSearchParams(window.location.search).get("embed") === "1";
  if (embedParam || isFramed) {
    document.documentElement.dataset.embed = "1";
  }

  let heightRaf = 0;
  let lastPostedHeight = 0;
  const emitHeight = () => {
    heightRaf = 0;
    const height = Math.ceil(document.documentElement.scrollHeight);
    if (height <= 0 || height === lastPostedHeight) return;
    lastPostedHeight = height;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "aifocus:lab-height", height }, "*");
    }
  };

  const scheduleHeightPost = () => {
    if (heightRaf) return;
    heightRaf = window.requestAnimationFrame(emitHeight);
  };

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(scheduleHeightPost);
    ro.observe(document.documentElement);
    if (document.body) {
      ro.observe(document.body);
    }
  } else {
    window.addEventListener("resize", scheduleHeightPost);
  }
  scheduleHeightPost();
}

/**
 * Polyfill Invoker Commands (commandfor / command) strictly when native HTMLButtonElement.prototype.commandForElement is absent.
 */
function setupInvokerCommandsFallback() {
  const hasNativeInvoker = "commandForElement" in HTMLButtonElement.prototype;
  const hasNativePopover = "popover" in HTMLElement.prototype;

  dom.invokerSupportPill.textContent = hasNativeInvoker
    ? "Invoker Commands: native button[commandfor] active"
    : "Invoker Commands: CommandEvent JS fallback active (native commandForElement absent)";

  const globalRef = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  if (!globalRef.CommandEvent) {
    globalRef.CommandEvent = class CommandEvent extends Event {
      /**
       * @param {string} type
       * @param {{ source?: Element | null, command?: string } & EventInit} [init]
       */
      constructor(type, init = {}) {
        super(type, init);
        this.source = init.source ?? null;
        this.command = init.command ?? "";
      }
    };
  }

  if (hasNativeInvoker) {
    return;
  }

  document.addEventListener("click", (event) => {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    const button = path.find(
      (node) => node instanceof HTMLButtonElement && node.hasAttribute("commandfor"),
    );
    if (!(button instanceof HTMLButtonElement)) return;

    const targetId = button.getAttribute("commandfor");
    const command = button.getAttribute("command");
    if (!targetId || !command) return;

    const target = document.getElementById(targetId);
    if (!target) return;

    if (command === "toggle-popover") {
      if (hasNativePopover && typeof target.togglePopover === "function") {
        target.togglePopover();
      } else {
        target.classList.toggle(":popover-open");
      }
      button.setAttribute(
        "aria-expanded",
        String(target.matches(":popover-open") || target.classList.contains(":popover-open")),
      );
      return;
    }

    if (command === "show-popover") {
      if (hasNativePopover && typeof target.showPopover === "function") {
        target.showPopover();
      } else {
        target.classList.add(":popover-open");
      }
      return;
    }

    if (command === "hide-popover") {
      if (hasNativePopover && typeof target.hidePopover === "function") {
        target.hidePopover();
      } else {
        target.classList.remove(":popover-open");
      }
      return;
    }

    if (command === "show-modal" && target instanceof HTMLDialogElement) {
      if (!target.open) {
        target.showModal();
      }
      return;
    }

    if (command === "close" && target instanceof HTMLDialogElement) {
      if (target.open) {
        target.close();
      }
      return;
    }

    if (command.startsWith("--")) {
      const CommandEventCtor = /** @type {new (type: string, init?: { command?: string, source?: Element | null }) => Event} */ (
        globalRef.CommandEvent
      );
      target.dispatchEvent(new CommandEventCtor("command", { command, source: button }));
    }
  });
}

/**
 * @param {string} actionName
 * @returns {HTMLFormElement | null}
 */
function getFormElement(actionName) {
  const el = document.getElementById(`human-form-${actionName}`);
  return el instanceof HTMLFormElement ? el : null;
}

/**
 * @param {string} actionName
 */
function selectHumanAction(actionName) {
  if (!ACTION_DEFINITIONS[actionName]) return;
  appState.activeHumanAction = actionName;

  for (const el of dom.tabsContainer.querySelectorAll("[role='tab']")) {
    const tab = /** @type {HTMLElement} */ (el);
    const isSelected = tab.dataset.action === actionName;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
  }

  for (const el of dom.formStage.querySelectorAll("form.action-form")) {
    const form = /** @type {HTMLFormElement} */ (el);
    form.hidden = form.dataset.action !== actionName;
  }

  renderSchemaPopover();
  const activeForm = getFormElement(actionName);
  if (activeForm) {
    evaluateNativeVsSchemaParity(activeForm, actionName);
  }
  renderWireSnapshots();
}

/**
 * @param {string} actionName
 */
function resetFormFields(actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  const form = getFormElement(actionName);
  if (!action || !form) return;

  for (const field of action.fields) {
    const control = form.elements.namedItem(field.name);
    if (!control) continue;
    if (control instanceof HTMLInputElement && control.type === "checkbox") {
      control.checked = Boolean(field.default);
      control.setCustomValidity("");
    } else if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.value = field.default !== undefined ? String(field.default) : "";
      control.setCustomValidity("");
    }
    if (control instanceof HTMLElement) {
      control.removeAttribute("aria-invalid");
      control.classList.remove("user-invalid-fallback", "user-valid-fallback");
    }
    const errEl = document.getElementById(`err-${actionName}-${field.name}`);
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
  }

  const summary = form.querySelector(".error-summary");
  if (summary instanceof HTMLElement) {
    clearNode(summary);
    summary.hidden = true;
  }
  evaluateNativeVsSchemaParity(form, actionName);
}

/**
 * @param {HTMLFormElement} form
 * @param {string} actionName
 */
function clearFormErrors(form, actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) return;
  for (const field of action.fields) {
    const control = form.elements.namedItem(field.name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity("");
    }
    if (control instanceof HTMLElement) {
      control.removeAttribute("aria-invalid");
      control.classList.remove("user-invalid-fallback");
    }
    const errEl = document.getElementById(`err-${actionName}-${field.name}`);
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
  }
  const summary = form.querySelector(".error-summary");
  if (summary instanceof HTMLElement) {
    clearNode(summary);
    summary.hidden = true;
  }
}

/**
 * @param {HTMLFormElement} form
 * @param {string} actionName
 * @param {Array<{ field: string, code: string, message: string }>} errors
 * @param {string} [prefixLabel]
 * @returns {{ focus: () => void } | null}
 */
function applyFormErrors(form, actionName, errors, prefixLabel = "Validation rejected:") {
  clearFormErrors(form, actionName);

  const summary = form.querySelector(".error-summary");
  if (summary instanceof HTMLElement) {
    const title = createEl("strong", { textContent: prefixLabel });
    const list = createEl(
      "ul",
      {},
      errors.map((issue) =>
        createEl("li", { textContent: `[${issue.code}] ${issue.field}: ${issue.message}` }),
      ),
    );
    summary.appendChild(title);
    summary.appendChild(list);
    summary.hidden = false;
  }

  /** @type {{ focus: () => void } | null} */
  let firstInvalidControl = null;
  for (const issue of errors) {
    const control = form.elements.namedItem(issue.field);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity(issue.message);
    }
    if (control instanceof HTMLElement) {
      control.setAttribute("aria-invalid", "true");
      control.classList.add("user-invalid-fallback");
      if (!firstInvalidControl) firstInvalidControl = control;
    }
    const errEl = document.getElementById(`err-${actionName}-${issue.field}`);
    if (errEl) {
      errEl.textContent = `${issue.message} (${issue.code})`;
      errEl.hidden = false;
    }
  }

  return firstInvalidControl;
}

/**
 * Compare raw native HTML5 constraint validation (`form.checkValidity()`) against canonical
 * `validateActionArgs()`, surfacing whitespace-only or conditional `if/then` divergences.
 * @param {HTMLFormElement} form
 * @param {string} actionName
 * @returns {{ rawNativeValid: boolean, schemaValid: boolean, diverged: boolean, summary: string }}
 */
function evaluateNativeVsSchemaParity(form, actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) {
    return { rawNativeValid: true, schemaValid: true, diverged: false, summary: "" };
  }

  // Temporarily clear customValidity to measure raw HTML5 constraint validation
  for (const field of action.fields) {
    const control = form.elements.namedItem(field.name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity("");
    }
  }

  const rawNativeValid = form.checkValidity();
  const coerced = coerceFormData(actionName, new FormData(form));
  const schemaValidation = validateActionArgs(actionName, coerced);
  const schemaValid = schemaValidation.valid;
  const diverged = rawNativeValid !== schemaValid;

  let summary;
  if (appState.schemaDriftMode) {
    summary = `DRIFT MODE: raw form.checkValidity()=${rawNativeValid} vs canonical validateActionArgs()=${schemaValid} (DOM constraints intentionally mutated).`;
  } else if (diverged) {
    const codes = schemaValidation.errors.map((e) => `${e.field}:${e.code}`).join(", ");
    summary = `FALSIFICATION SIGNAL — raw HTML5 checkValidity()=${rawNativeValid}, canonical validateActionArgs()=${schemaValid} [${codes || "mismatch"}]. Bridged via setCustomValidity().`;
  } else {
    summary = `Native HTML5 form.checkValidity()=${rawNativeValid} matches canonical validateActionArgs()=${schemaValid} for ${actionName}.`;
  }

  dom.nativeParityStrip.textContent = summary;
  dom.nativeParityStrip.classList.toggle("is-diverged", diverged || appState.schemaDriftMode);

  // Sync canonical errors back into customValidity on fields with errors so :user-invalid stays aligned
  for (const issue of schemaValidation.errors) {
    const control = form.elements.namedItem(issue.field);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity(issue.message);
    }
  }

  return { rawNativeValid, schemaValid, diverged, summary };
}

/**
 * Dynamically generate ARIA-accessible semantic HTML forms + declarative WebMCP attributes
 * from ACTION_DEFINITIONS. When Schema Drift Mode is enabled, intentionally diverges only
 * the DOM form (adding UI-only enum "urgent" and relaxing title minlength) without touching
 * ACTION_DEFINITIONS / WebMCP / Edge Worker.
 */
function buildHumanForms() {
  clearNode(dom.tabsContainer);
  clearNode(dom.formStage);

  for (const actionName of ACTION_NAMES) {
    const action = ACTION_DEFINITIONS[actionName];
    const isFirst = actionName === appState.activeHumanAction;

    const tabBtn = createEl("button", {
      type: "button",
      role: "tab",
      className: "tab-btn",
      id: `tab-${actionName}`,
      "aria-selected": String(isFirst),
      "aria-controls": `human-form-${actionName}`,
      tabindex: isFirst ? "0" : "-1",
      commandfor: "human-form-stage",
      command: "--select-action",
      dataset: { action: actionName },
      textContent: action.name,
    });
    dom.tabsContainer.appendChild(tabBtn);

    const form = /** @type {HTMLFormElement} */ (
      createEl("form", {
        className: "action-form",
        id: `human-form-${actionName}`,
        method: "post",
        action: "/api/validate-action",
        novalidate: true,
        hidden: !isFirst,
        dataset: { action: actionName },
        toolname: action.name,
        tooldescription: action.description,
        toolautosubmit: action.toolautosubmit ? true : false,
      })
    );

    const metaBar = createEl("div", { className: "form-meta-bar" }, [
      createEl("span", { textContent: `toolname="${action.name}"` }),
      createEl("span", {
        textContent: action.conditionalRules?.length
          ? "JSON Schema if/then conditional rules active"
          : action.toolautosubmit
            ? "toolautosubmit: enabled"
            : "toolautosubmit: omitted (confirmation required)",
      }),
    ]);
    form.appendChild(metaBar);

    for (const field of action.fields) {
      const inputId = `field-${actionName}-${field.name}`;
      const hintId = `hint-${actionName}-${field.name}`;
      const errId = `err-${actionName}-${field.name}`;

      const group = createEl("div", { className: "field-group" });
      const hint = createEl("span", {
        id: hintId,
        className: "field-hint",
        textContent: field.description,
      });

      if (field.type === "boolean") {
        group.appendChild(hint);
        const input = createEl("input", {
          type: "checkbox",
          id: inputId,
          name: field.name,
          checked: Boolean(field.default),
          required: field.required,
          "aria-describedby": hintId,
          "aria-errormessage": errId,
          toolparamdescription: field.description,
        });
        const label = createEl("label", { for: inputId }, [
          field.label,
          field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        ]);
        group.appendChild(createEl("div", { className: "checkbox-row" }, [input, label]));
      } else if (Array.isArray(field.enum)) {
        const label = createEl("label", { for: inputId }, [
          field.label,
          field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        ]);
        group.appendChild(label);
        group.appendChild(hint);

        const select = /** @type {HTMLSelectElement} */ (
          /** @type {unknown} */ (
            createEl("select", {
              id: inputId,
              name: field.name,
              required: field.required,
              "aria-describedby": hintId,
              "aria-errormessage": errId,
              toolparamdescription: field.description,
            })
          )
        );

        if (!field.required) {
          select.appendChild(createEl("option", { value: "", textContent: "-- Keep current --" }));
        }
        for (const optionVal of field.enum) {
          const opt = /** @type {HTMLOptionElement} */ (
            createEl("option", { value: optionVal, textContent: optionVal })
          );
          if (field.default === optionVal) {
            opt.selected = true;
          }
          select.appendChild(opt);
        }

        // Intentional UI-only schema drift when Parity Drift Toggle is enabled
        if (
          appState.schemaDriftMode &&
          field.name === "priority" &&
          (actionName === "add_item" || actionName === "update_priority")
        ) {
          const driftedOpt = /** @type {HTMLOptionElement} */ (
            createEl("option", {
              value: "urgent",
              textContent: "urgent (UI-ONLY DRIFT — rejected by WebMCP & Edge)",
            })
          );
          select.appendChild(driftedOpt);
        }

        group.appendChild(select);
      } else if (field.type === "integer") {
        const label = createEl("label", { for: inputId }, [
          field.label,
          field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        ]);
        group.appendChild(label);
        group.appendChild(hint);

        const input = createEl("input", {
          type: "number",
          step: "1",
          id: inputId,
          name: field.name,
          value: field.default !== undefined && field.default !== "" ? String(field.default) : "",
          placeholder: field.placeholder ?? "",
          required: field.required,
          min: typeof field.minimum === "number" ? String(field.minimum) : undefined,
          max: typeof field.maximum === "number" ? String(field.maximum) : undefined,
          "aria-describedby": hintId,
          "aria-errormessage": errId,
          toolparamdescription: field.description,
        });
        group.appendChild(input);
      } else {
        const label = createEl("label", { for: inputId }, [
          field.label,
          field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        ]);
        group.appendChild(label);
        group.appendChild(hint);

        const effectiveMinLength =
          appState.schemaDriftMode && actionName === "add_item" && field.name === "title"
            ? 1
            : field.minLength;

        const input = createEl("input", {
          type: "text",
          id: inputId,
          name: field.name,
          value: field.default !== undefined ? String(field.default) : "",
          placeholder: field.placeholder ?? "",
          required: field.required,
          minlength:
            typeof effectiveMinLength === "number" && effectiveMinLength > 0
              ? effectiveMinLength
              : undefined,
          maxlength: typeof field.maxLength === "number" ? field.maxLength : undefined,
          pattern: field.pattern ?? undefined,
          "aria-describedby": hintId,
          "aria-errormessage": errId,
          toolparamdescription: field.description,
        });
        group.appendChild(input);
      }

      const errEl = createEl("span", {
        id: errId,
        className: "field-error",
        hidden: true,
      });
      group.appendChild(errEl);
      form.appendChild(group);
    }

    const summary = createEl("div", {
      className: "error-summary",
      role: "alert",
      hidden: true,
    });
    form.appendChild(summary);

    const actionsRow = createEl("div", { className: "form-actions" }, [
      createEl("button", {
        type: "submit",
        className: "btn btn-primary",
        textContent: action.submitLabel,
      }),
      createEl("button", {
        type: "button",
        className: "btn btn-secondary",
        commandfor: "human-form-stage",
        command: "--reset-form",
        dataset: { action: actionName },
        textContent: "Reset Fields",
      }),
    ]);
    form.appendChild(actionsRow);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      evaluateNativeVsSchemaParity(form, actionName);
      const formData = new FormData(form);
      const args = coerceFormData(actionName, formData);
      const outcome = handleHumanSubmission(actionName, args);

      const submitEvent = /** @type {SubmitEvent & { agentInvoked?: boolean, respondWith?: (p: Promise<unknown>) => void }} */ (
        event
      );
      if (submitEvent.agentInvoked && typeof submitEvent.respondWith === "function") {
        submitEvent.respondWith(
          Promise.resolve(
            outcome.ok
              ? { ok: true, hash: outcome.hash, state: outcome.state }
              : { ok: false, errors: outcome.validation.errors, error: outcome.error },
          ),
        );
      }
    });

    dom.formStage.appendChild(form);
  }
}

/**
 * Bind delegated listeners on #human-form-stage once so rebuilding forms in drift mode never duplicates listeners.
 */
function wireFormStageDelegatedListeners() {
  /**
   * @param {EventTarget | null} target
   */
  const syncFieldState = (target) => {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    const form = target.closest("form.action-form");
    if (!(form instanceof HTMLFormElement)) return;
    const actionName = form.dataset.action;
    if (!actionName) return;

    evaluateNativeVsSchemaParity(form, actionName);

    const coerced = coerceFormData(actionName, new FormData(form));
    const validation = validateActionArgs(actionName, coerced);
    const fieldIssue = validation.errors.find((e) => e.field === target.name);

    const isNativeUserInvalidSupported = CSS.supports("selector(:user-invalid)");
    const invalid =
      Boolean(fieldIssue) ||
      (isNativeUserInvalidSupported ? target.matches(":user-invalid") : !target.checkValidity());

    if (invalid) {
      target.setAttribute("aria-invalid", "true");
      target.classList.add("user-invalid-fallback");
      const errEl = document.getElementById(`err-${actionName}-${target.name}`);
      if (errEl) {
        errEl.textContent = fieldIssue
          ? `${fieldIssue.message} (${fieldIssue.code})`
          : target.validationMessage || "Invalid field value.";
        errEl.hidden = false;
      }
    } else {
      target.removeAttribute("aria-invalid");
      target.classList.remove("user-invalid-fallback");
      const errEl = document.getElementById(`err-${actionName}-${target.name}`);
      if (errEl) {
        errEl.textContent = "";
        errEl.hidden = true;
      }
    }
  };

  dom.formStage.addEventListener("blur", (e) => syncFieldState(e.target), true);
  dom.formStage.addEventListener("change", (e) => syncFieldState(e.target), true);
  dom.formStage.addEventListener("input", (e) => {
    const target = e.target;
    if (target instanceof HTMLElement && target.hasAttribute("aria-invalid")) {
      syncFieldState(target);
    }
  });

  // Unified Invoker Command listener directly on #human-form-stage
  dom.formStage.addEventListener("command", (event) => {
    const cmdEvent = /** @type {Event & { command?: string, source?: Element | null }} */ (event);
    const cmd = cmdEvent.command;
    const source = cmdEvent.source;
    if (cmd === "--select-action" && source instanceof HTMLElement) {
      const actionName = source.dataset.action;
      if (actionName) selectHumanAction(actionName);
      return;
    }
    if (cmd === "--reset-form" && source instanceof HTMLElement) {
      const actionName = source.dataset.action;
      if (actionName) resetFormFields(actionName);
      return;
    }
    if (cmd === "--target-task" && source instanceof HTMLElement) {
      const taskId = source.dataset.taskId;
      if (!taskId) return;
      const targetAction =
        appState.activeHumanAction === "assign_owner" ||
        appState.activeHumanAction === "escalate_incident"
          ? appState.activeHumanAction
          : "update_priority";
      selectHumanAction(targetAction);
      const form = getFormElement(targetAction);
      const idInput = form?.elements.namedItem("id");
      if (idInput instanceof HTMLInputElement) {
        idInput.value = taskId;
        idInput.focus();
      }
      selectWebMcpTool(targetAction);
      try {
        const parsed = /** @type {Record<string, unknown>} */ (JSON.parse(dom.argsEditor.value));
        parsed.id = taskId;
        dom.argsEditor.value = JSON.stringify(parsed, null, 2);
      } catch {
        // Keep current editor text if invalid JSON
      }
    }
  });
}

function renderSchemaPopover() {
  const action = ACTION_DEFINITIONS[appState.activeHumanAction];
  if (!action) return;
  dom.popoverActionDesc.textContent = action.description;
  clearNode(dom.popoverActionMeta);

  const metaEntries = [
    ["toolname", action.name],
    ["toolautosubmit", action.toolautosubmit ? "true (safe reversible action)" : "omitted (requires review)"],
    [
      "annotations",
      `readOnly=${action.annotations.readOnlyHint}, destructive=${action.annotations.destructiveHint}, idempotent=${action.annotations.idempotentHint}`,
    ],
    [
      "fields",
      action.fields
        .map((f) => `${f.name}:${f.type}${f.required ? "!" : "?"}${f.enum ? `[${f.enum.join("|")}]` : ""}`)
        .join(", "),
    ],
  ];

  if (action.conditionalRules?.length) {
    metaEntries.push([
      "conditionalRules",
      action.conditionalRules.map((r) => r.description).join(" "),
    ]);
  }

  for (const [term, def] of metaEntries) {
    dom.popoverActionMeta.appendChild(createEl("dt", { textContent: term }));
    dom.popoverActionMeta.appendChild(createEl("dd", { textContent: def }));
  }
}

/**
 * Execute a Human DOM form submission against domState.
 * When Schema Drift Mode is active and the DOM form accepts an unbacked UI-only value
 * (such as priority="urgent"), demonstrate what breaks: the drifted DOM applies the UI-only
 * state while canonical WebMCP & Edge /api/validate-action reject it, breaking hash parity.
 * @param {string} actionName
 * @param {Record<string, unknown>} args
 */
function handleHumanSubmission(actionName, args) {
  const form = getFormElement(actionName);
  const beforeHash = hashState(appState.domState);
  const outcome = executeAction(appState.domState, actionName, args);

  // Live Schema Drift demonstration: UI accepted "urgent" (or relaxed title length), canonical schema rejected it
  if (
    !outcome.ok &&
    appState.schemaDriftMode &&
    (actionName === "add_item" || actionName === "update_priority") &&
    args.priority === "urgent"
  ) {
    const driftedState = /** @type {BoardState} */ (JSON.parse(JSON.stringify(appState.domState)));
    if (actionName === "add_item") {
      const id = `TASK-${String(driftedState.nextSequence).padStart(3, "0")}`;
      driftedState.nextSequence += 1;
      driftedState.items.push({
        id,
        title: String(args.title || "Drifted UI task"),
        priority: /** @type {any} */ ("urgent"),
        status: "open",
        owner: String(args.owner || "unassigned"),
        note: "[UI-ONLY DRIFT: rejected by WebMCP & Edge]",
      });
    } else {
      const target = driftedState.items.find((i) => i.id === String(args.id));
      if (target) {
        target.priority = /** @type {any} */ ("urgent");
        target.note = "[UI-ONLY DRIFT: rejected by WebMCP & Edge]";
      }
    }
    driftedState.appliedCount += 1;
    driftedState.lastAction = { name: `${actionName} (DRIFTED DOM)`, args: /** @type {any} */ ({ ...args }) };
    appState.domState = driftedState;
    appState.domMutations += 1;
    appState.driftBreakDetected = true;
    appState.lastRejectionParity = "BROKEN BY DRIFT (DOM accepted, WebMCP/Edge rejected)";

    const afterHash = hashState(driftedState);
    if (form) {
      clearFormErrors(form, actionName);
    }

    recordTrace({
      modality: "DRIFTED DOM",
      action: actionName,
      ok: true,
      args,
      beforeHash,
      afterHash,
      errors: [],
    });

    // Mirror the exact drifted payload into WebMCP & Edge to show live rejection
    selectWebMcpTool(actionName);
    dom.argsEditor.value = JSON.stringify(args, null, 2);
    runRegisteredWebMcpTool(actionName, args);
    void runEdgeValidationCheck(actionName, args);

    renderAll();
    return {
      ok: true,
      state: driftedState,
      hash: afterHash,
      validation: outcome.validation,
      error: null,
    };
  }

  if (!outcome.ok) {
    const errors =
      outcome.validation.errors.length > 0
        ? outcome.validation.errors
        : [{ field: "id", code: "DOMAIN_ERROR", message: outcome.error ?? "Execution failed." }];
    if (form) {
      const firstInvalid = applyFormErrors(form, actionName, errors);
      firstInvalid?.focus();
    }
    recordTrace({
      modality: "HUMAN FORM",
      action: actionName,
      ok: false,
      args,
      beforeHash,
      afterHash: beforeHash,
      errors,
    });
    renderAll();
    return outcome;
  }

  if (form) {
    clearFormErrors(form, actionName);
  }
  appState.domState = outcome.state;
  appState.domMutations += 1;
  appState.driftBreakDetected = false;

  const toolHash = hashState(appState.toolState);
  if (outcome.hash === toolHash) {
    appState.verifiedParityMatches += 1;
  }

  recordTrace({
    modality: "HUMAN FORM",
    action: actionName,
    ok: true,
    args: outcome.validation.normalizedArgs,
    beforeHash,
    afterHash: outcome.hash,
    errors: [],
  });

  renderAll();
  return outcome;
}

/**
 * Execute a Headless WebMCP tool invocation against toolState.
 * @param {string} toolName
 * @param {unknown} rawArgs
 */
function handleWebMcpExecution(toolName, rawArgs) {
  clearNode(dom.webmcpErrorBox);
  dom.webmcpErrorBox.hidden = true;

  const beforeHash = hashState(appState.toolState);
  const outcome = executeAction(appState.toolState, toolName, rawArgs);

  if (!outcome.ok) {
    const errors =
      outcome.validation.errors.length > 0
        ? outcome.validation.errors
        : [{ field: "_domain", code: "DOMAIN_ERROR", message: outcome.error ?? "Execution failed." }];

    dom.webmcpErrorBox.appendChild(createEl("strong", { textContent: "WebMCP validation rejected:" }));
    dom.webmcpErrorBox.appendChild(
      createEl(
        "ul",
        {},
        errors.map((issue) =>
          createEl("li", { textContent: `[${issue.code}] ${issue.field}: ${issue.message}` }),
        ),
      ),
    );
    dom.webmcpErrorBox.hidden = false;

    recordTrace({
      modality: "WEBMCP TOOL",
      action: toolName,
      ok: false,
      args: rawArgs,
      beforeHash,
      afterHash: beforeHash,
      errors,
    });
    renderAll();
    return outcome;
  }

  appState.toolState = outcome.state;
  appState.toolInvocations += 1;

  const domHash = hashState(appState.domState);
  if (outcome.hash === domHash) {
    appState.verifiedParityMatches += 1;
    appState.driftBreakDetected = false;
  }

  recordTrace({
    modality: "WEBMCP TOOL",
    action: toolName,
    ok: true,
    args: outcome.validation.normalizedArgs,
    beforeHash,
    afterHash: outcome.hash,
    errors: [],
  });

  renderAll();
  return outcome;
}

/**
 * @param {TraceEntry} entry
 */
function recordTrace(entry) {
  appState.traceEvents.unshift(entry);
  if (appState.traceEvents.length > 24) {
    appState.traceEvents.length = 24;
  }
}

/**
 * Register all tools derived from ACTION_DEFINITIONS using native WebMCP modelContext or an in-page polyfill
 * exposing `registerTool`, `listTools`, and `executeTool`.
 */
function registerWebMcpTools() {
  appState.toolAbortController.abort();
  appState.toolAbortController = new AbortController();
  appState.registeredTools.clear();

  const tools = deriveWebMcpTools();
  const docAny = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (document));
  const navAny = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (navigator));
  const candidateContext = /** @type {Record<string, unknown> | null} */ (
    typeof docAny.modelContext === "object" && docAny.modelContext !== null
      ? docAny.modelContext
      : typeof navAny.modelContext === "object" && navAny.modelContext !== null
        ? navAny.modelContext
        : null
  );

  const hasNativeRegisterTool = Boolean(
    candidateContext &&
      !candidateContext.isPolyfill &&
      typeof candidateContext.registerTool === "function",
  );

  // In-page WebMCP polyfill registry mirrors registerTool + exposes listTools() & executeTool().
  const polyfillContext = {
    isPolyfill: true,
    /**
     * @param {RegisteredToolDescriptor} toolDef
     * @param {{ signal?: AbortSignal }} [options]
     */
    registerTool(toolDef, options = {}) {
      appState.registeredTools.set(toolDef.name, toolDef);
      if (options.signal) {
        options.signal.addEventListener(
          "abort",
          () => {
            appState.registeredTools.delete(toolDef.name);
          },
          { once: true },
        );
      }
      return Promise.resolve();
    },
    listTools() {
      return Array.from(appState.registeredTools.values()).map(
        ({ name, description, inputSchema, annotations }) => ({
          name,
          description,
          inputSchema,
          annotations,
        }),
      );
    },
    /**
     * @param {string} name
     * @param {unknown} args
     */
    executeTool(name, args) {
      const tool = appState.registeredTools.get(name);
      if (!tool) {
        return Promise.resolve({
          isError: true,
          message: `Tool "${name}" is not registered.`,
        });
      }
      return Promise.resolve(tool.execute(args));
    },
  };

  if (!hasNativeRegisterTool) {
    try {
      if (!("modelContext" in navigator) || /** @type {Record<string, unknown>} */ (navAny.modelContext)?.isPolyfill) {
        Object.defineProperty(navigator, "modelContext", {
          value: polyfillContext,
          configurable: true,
        });
      }
    } catch {
      // Ignore if host browser locks navigator properties
    }
  }

  for (const toolMeta of tools) {
    /** @type {RegisteredToolDescriptor} */
    const toolDescriptor = {
      ...toolMeta,
      execute(args) {
        const outcome = handleWebMcpExecution(toolMeta.name, args);
        if (!outcome.ok) {
          return {
            isError: true,
            errors: outcome.validation.errors,
            message: outcome.error,
          };
        }
        return {
          isError: false,
          hash: outcome.hash,
          appliedCount: outcome.state.appliedCount,
          itemsCount: outcome.state.items.length,
        };
      },
    };

    polyfillContext.registerTool(toolDescriptor, { signal: appState.toolAbortController.signal });
    if (hasNativeRegisterTool && candidateContext && typeof candidateContext.registerTool === "function") {
      const registerFn = /** @type {(t: RegisteredToolDescriptor, opts: { signal: AbortSignal }) => unknown} */ (
        candidateContext.registerTool
      );
      Promise.resolve(
        registerFn.call(candidateContext, toolDescriptor, {
          signal: appState.toolAbortController.signal,
        }),
      ).catch(() => {
        // Native preview flags can reject outside secure contexts or duplicate tabs
      });
    }
  }

  dom.webmcpRuntimePill.classList.remove("is-native", "is-polyfill");
  if (hasNativeRegisterTool) {
    dom.webmcpRuntimePill.classList.add("is-native");
    dom.webmcpRuntimePill.textContent = `Native modelContext Active (${tools.length} tools)`;
  } else {
    dom.webmcpRuntimePill.classList.add("is-polyfill");
    dom.webmcpRuntimePill.textContent = `Polyfill Active (${tools.length} tools · list/execute)`;
  }
}

function buildWebMcpConsole() {
  clearNode(dom.toolSelect);
  for (const tool of deriveWebMcpTools()) {
    dom.toolSelect.appendChild(
      createEl("option", {
        value: tool.name,
        textContent: `${tool.name} — ${tool.description.slice(0, 64)}`,
      }),
    );
  }
  selectWebMcpTool(appState.activeToolName);
}

/**
 * @param {string} toolName
 */
function selectWebMcpTool(toolName) {
  const action = ACTION_DEFINITIONS[toolName];
  if (!action) return;
  appState.activeToolName = toolName;
  dom.toolSelect.value = toolName;
  dom.argsEditor.value = JSON.stringify(action.exampleArgs, null, 2);
  clearNode(dom.webmcpErrorBox);
  dom.webmcpErrorBox.hidden = true;

  clearNode(dom.toolAnnotations);
  const badges = [
    `readOnlyHint: ${action.annotations.readOnlyHint}`,
    `destructiveHint: ${action.annotations.destructiveHint}`,
    `idempotentHint: ${action.annotations.idempotentHint}`,
  ];
  for (const label of badges) {
    dom.toolAnnotations.appendChild(createEl("span", { className: "pill", textContent: label }));
  }
}

function renderTaskBoard() {
  clearNode(dom.taskBoardList);

  const domItems = appState.domState.items;
  const toolById = new Map(appState.toolState.items.map((t) => [t.id, t]));
  const domById = new Map(domItems.map((t) => [t.id, t]));

  const allIds = [...new Set([...domItems.map((t) => t.id), ...appState.toolState.items.map((t) => t.id)])];

  dom.activeTaskCount.textContent = `${domItems.length} DOM active`;
  dom.archivedTaskCount.textContent = `${appState.domState.archivedCount} archived`;

  if (allIds.length === 0) {
    dom.taskBoardList.appendChild(
      createEl("li", {
        className: "task-card muted",
        textContent: "No active tasks on the board. Submit add_item to create one.",
      }),
    );
    return;
  }

  for (const id of allIds) {
    const domItem = domById.get(id);
    const toolItem = toolById.get(id);
    const displayItem = domItem ?? toolItem;
    if (!displayItem) continue;

    let parityLabel = "PARITY SYNCED";
    let parityClass = "pill-parity-ok";
    if (domItem && !toolItem) {
      parityLabel = "DOM TRACK ONLY";
      parityClass = "pill-parity-diff";
    } else if (!domItem && toolItem) {
      parityLabel = "WEBMCP TRACK ONLY";
      parityClass = "pill-parity-diff";
    } else if (canonicalJson(domItem) !== canonicalJson(toolItem)) {
      parityLabel = "TRACKS DIFFER";
      parityClass = "pill-parity-diff";
    }

    const priorityClass =
      displayItem.priority === "critical" || /** @type {string} */ (displayItem.priority) === "urgent"
        ? "pill pill-priority-critical"
        : displayItem.priority === "high"
          ? "pill pill-priority-high"
          : "pill";

    const card = createEl("li", { className: "task-card" }, [
      createEl("div", { className: "task-top" }, [
        createEl("span", { className: "task-id", textContent: displayItem.id }),
        createEl("div", { className: "task-badges" }, [
          createEl("span", { className: priorityClass, textContent: displayItem.priority }),
          createEl("span", { className: "pill", textContent: displayItem.status }),
          createEl("span", { className: `pill ${parityClass}`, textContent: parityLabel }),
        ]),
      ]),
      createEl("p", { className: "task-title", textContent: displayItem.title }),
      createEl("div", { className: "task-meta" }, [
        createEl("span", {
          textContent: displayItem.note
            ? `owner: ${displayItem.owner} · note: ${displayItem.note}`
            : `owner: ${displayItem.owner}`,
        }),
        createEl("button", {
          type: "button",
          className: "btn btn-ghost btn-sm",
          commandfor: "human-form-stage",
          command: "--target-task",
          dataset: { taskId: displayItem.id },
          textContent: `Target ${displayItem.id}`,
        }),
      ]),
    ]);
    dom.taskBoardList.appendChild(card);
  }
}

function renderParityCounter() {
  const domHash = hashState(appState.domState);
  const toolHash = hashState(appState.toolState);
  const matched = domHash === toolHash;

  dom.domStateHash.textContent = domHash;
  dom.toolStateHash.textContent = toolHash;
  dom.hashEqSymbol.textContent = matched ? "===" : "!==";

  dom.stickyDomHash.textContent = domHash;
  dom.stickyToolHash.textContent = toolHash;
  dom.stickyHashEq.textContent = matched ? "===" : "!==";
  dom.stickyDriftPill.hidden = !appState.schemaDriftMode;

  let statusText;
  dom.parityCard.classList.remove("is-matched", "is-diverged");
  dom.stickyParityBar.classList.remove("is-matched", "is-diverged", "is-drift-broken");

  if (matched) {
    statusText =
      appState.domMutations === 0 && appState.toolInvocations === 0
        ? "INITIAL PARITY (SEED)"
        : "BYTE-IDENTICAL PARITY";
    dom.parityCard.classList.add("is-matched");
    dom.stickyParityBar.classList.add("is-matched");
  } else if (appState.driftBreakDetected) {
    statusText = "SCHEMA DRIFT — HASH PARITY BROKEN";
    dom.parityCard.classList.add("is-diverged");
    dom.stickyParityBar.classList.add("is-drift-broken");
  } else {
    statusText = "TRACKS OFFSET — INVOKE MATCHING ACTION";
    dom.parityCard.classList.add("is-diverged");
    dom.stickyParityBar.classList.add("is-diverged");
  }

  dom.parityStatusBadge.textContent = statusText;
  dom.stickyParityStatus.textContent = statusText;

  dom.domActionCount.textContent = String(appState.domMutations);
  dom.toolActionCount.textContent = String(appState.toolInvocations);
  dom.parityMatchCount.textContent = String(appState.verifiedParityMatches);
  dom.rejectionParityStatus.textContent = appState.lastRejectionParity;
}

function renderTraceFeed() {
  clearNode(dom.traceFeed);
  dom.traceCount.textContent = `${appState.traceEvents.length} events`;

  if (appState.traceEvents.length === 0) {
    dom.traceFeed.appendChild(
      createEl("li", {
        className: "trace-entry muted",
        textContent: "No executions yet. Run steps 1-4 above or submit either interface.",
      }),
    );
    return;
  }

  for (const entry of appState.traceEvents) {
    const item = createEl(
      "li",
      { className: entry.ok ? "trace-entry" : "trace-entry is-error" },
      [
        createEl("div", { className: "trace-entry-head" }, [
          createEl("strong", { textContent: `${entry.modality} · ${entry.action}` }),
          createEl("span", {
            textContent: entry.ok
              ? `APPLIED -> ${entry.afterHash}`
              : `REJECTED (${entry.errors.map((e) => `${e.field}:${e.code}`).join(", ")})`,
          }),
        ]),
        createEl("div", {
          className: "trace-entry-body",
          textContent: `args=${JSON.stringify(entry.args)} | pre=${entry.beforeHash}`,
        }),
      ],
    );
    dom.traceFeed.appendChild(item);
  }
}

/**
 * Render the canonical schema source dynamically from ACTION_DEFINITIONS + deriveJsonSchema()
 * instead of maintaining a static hardcoded copy inside public/index.html.
 */
function renderDynamicBlueprintSchema() {
  const dynamicSnapshot = {
    sourceModule: "public/lib/canonical-schema.js",
    actionNames: ACTION_NAMES,
    actions: ACTION_DEFINITIONS,
    derivedJsonSchema: deriveJsonSchema(),
  };
  highlightElement(
    dom.blueprintSchemaSource,
    JSON.stringify(dynamicSnapshot, null, 2),
    "json",
  );
}

function renderWireSnapshots() {
  const schemaData = appState.schemaResponseCache ?? {
    source: "local-module",
    webMcpTools: deriveWebMcpTools(),
    jsonSchema: deriveJsonSchema(),
  };
  highlightElement(
    dom.wireSchemaView,
    JSON.stringify(
      {
        webMcpTools: schemaData.webMcpTools,
        jsonSchema: schemaData.jsonSchema,
      },
      null,
      2,
    ),
    "json",
  );

  const activeForm = getFormElement(appState.activeHumanAction);
  const markup = activeForm ? formatElementTree(activeForm) : "";
  const domHash = hashState(appState.domState);
  const toolHash = hashState(appState.toolState);

  highlightElement(
    dom.wireDomSnapshotView,
    [
      `// Generated <form> DOM for active action "${appState.activeHumanAction}" (driftMode=${appState.schemaDriftMode})`,
      markup,
      "",
      `// Parity Snapshot (${domHash === toolHash ? "DOM === TOOL" : "DOM !== TOOL"})`,
      JSON.stringify(
        {
          domHash,
          toolHash,
          schemaDriftMode: appState.schemaDriftMode,
          domState: appState.domState,
          toolState: appState.toolState,
        },
        null,
        2,
      ),
    ].join("\n"),
    "js",
  );

  if (appState.httpWireLog.length === 0) {
    highlightElement(dom.wireHttpLogView, "// Waiting for Edge Worker HTTP traffic...", "wire");
  } else {
    highlightElement(
      dom.wireHttpLogView,
      appState.httpWireLog
        .map((entry) =>
          [
            `>>> ${entry.method} ${entry.path}`,
            entry.requestBody ? `Request Body: ${JSON.stringify(entry.requestBody)}` : null,
            `<<< HTTP ${entry.status}`,
            `content-type: ${entry.headers["content-type"] ?? "n/a"}`,
            `content-security-policy: ${entry.headers["content-security-policy"] ?? "n/a"}`,
            JSON.stringify(entry.responseBody, null, 2),
          ]
            .filter(Boolean)
            .join("\n"),
        )
        .join("\n\n────────────────────────────────────────\n\n"),
      "wire",
    );
  }
}

function renderAll() {
  renderTaskBoard();
  renderParityCounter();
  renderTraceFeed();
  renderWireSnapshots();
}

/**
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 */
async function callEdgeApi(method, path, body = undefined) {
  /** @type {Record<string, string>} */
  const headers = { Accept: "application/json" };
  /** @type {RequestInit} */
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const response = await fetch(path, init);
  const responseBody = /** @type {Record<string, unknown>} */ (await response.json());

  appState.httpWireLog.unshift({
    method,
    path,
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type"),
      "content-security-policy": response.headers.get("content-security-policy"),
    },
    requestBody: body ?? null,
    responseBody,
  });
  if (appState.httpWireLog.length > 8) {
    appState.httpWireLog.length = 8;
  }

  renderWireSnapshots();
  return { status: response.status, body: responseBody };
}

/**
 * @param {string} action
 * @param {unknown} args
 */
async function runEdgeValidationCheck(action, args) {
  try {
    return await callEdgeApi("POST", "/api/validate-action", { action, args });
  } catch (err) {
    appState.httpWireLog.unshift({
      method: "POST",
      path: "/api/validate-action",
      status: "NETWORK_ERROR",
      headers: {},
      requestBody: { action, args },
      responseBody: { error: err instanceof Error ? err.message : String(err) },
    });
    renderWireSnapshots();
    return null;
  }
}

/**
 * @param {string} toolName
 * @param {unknown} args
 */
function runRegisteredWebMcpTool(toolName, args) {
  const registered = appState.registeredTools.get(toolName);
  if (registered && typeof registered.execute === "function") {
    return registered.execute(args);
  }
  return handleWebMcpExecution(toolName, args);
}

/**
 * Toggle Schema Drift Mode on/off and rebuild DOM forms to reflect drifted vs canonical constraints.
 */
function toggleSchemaDriftMode() {
  appState.schemaDriftMode = !appState.schemaDriftMode;
  dom.driftToggleBtn.setAttribute("aria-pressed", String(appState.schemaDriftMode));
  dom.driftToggleBtn.textContent = appState.schemaDriftMode
    ? "Schema Drift ACTIVE (DOM Diverged)"
    : "Simulate Schema Drift: Off";
  dom.driftWarningBanner.hidden = !appState.schemaDriftMode;

  if (!appState.schemaDriftMode) {
    appState.driftBreakDetected = false;
  }

  buildHumanForms();
  selectHumanAction(appState.activeHumanAction);
  renderAll();
}

/**
 * Guided verification actions (Steps 1-4)
 */
function setupGuidedActions() {
  const demoArgs = {
    title: "Verify WebMCP parity",
    priority: "high",
    owner: "alex",
  };

  // Step 1: Submit Form as Human
  dom.tryHumanSubmitBtn.addEventListener("click", () => {
    selectHumanAction("add_item");
    const form = getFormElement("add_item");
    if (!form) return;

    const titleEl = form.elements.namedItem("title");
    const priorityEl = form.elements.namedItem("priority");
    const ownerEl = form.elements.namedItem("owner");
    if (titleEl instanceof HTMLInputElement) titleEl.value = demoArgs.title;
    if (priorityEl instanceof HTMLSelectElement) priorityEl.value = demoArgs.priority;
    if (ownerEl instanceof HTMLInputElement) ownerEl.value = demoArgs.owner;

    // Pre-stage matching WebMCP tool so step 2 runs the exact counterpart
    selectWebMcpTool("add_item");
    dom.argsEditor.value = JSON.stringify(demoArgs, null, 2);

    form.requestSubmit();
  });

  // Step 2: Invoke Same Action via JSON WebMCP
  dom.tryWebMcpInvokeBtn.addEventListener("click", async () => {
    const toolName = dom.toolSelect.value || "add_item";
    /** @type {unknown} */
    let parsedArgs;
    try {
      parsedArgs = JSON.parse(dom.argsEditor.value);
    } catch {
      parsedArgs = demoArgs;
      dom.argsEditor.value = JSON.stringify(demoArgs, null, 2);
    }
    runRegisteredWebMcpTool(toolName, parsedArgs);
    await runEdgeValidationCheck(toolName, parsedArgs);
  });

  // Step 3: Trigger Whitespace-Only & Schema Validation Error (proving native HTML5 vs schema check)
  dom.tryValidationErrorBtn.addEventListener("click", async () => {
    const invalidArgs = {
      title: "   ",
      priority: "medium",
      owner: "",
    };

    selectHumanAction("add_item");
    const form = getFormElement("add_item");
    let domValidation = null;
    if (form) {
      const titleEl = form.elements.namedItem("title");
      const priorityEl = form.elements.namedItem("priority");
      const ownerEl = form.elements.namedItem("owner");
      if (titleEl instanceof HTMLInputElement) titleEl.value = invalidArgs.title;
      if (priorityEl instanceof HTMLSelectElement) priorityEl.value = invalidArgs.priority;
      if (ownerEl instanceof HTMLInputElement) ownerEl.value = invalidArgs.owner;

      domValidation = validateActionArgs("add_item", coerceFormData("add_item", new FormData(form)));
      form.requestSubmit();
    }

    selectWebMcpTool("add_item");
    dom.argsEditor.value = JSON.stringify(invalidArgs, null, 2);
    runRegisteredWebMcpTool("add_item", invalidArgs);
    const toolValidation = validateActionArgs("add_item", invalidArgs);

    const edgeRes = await runEdgeValidationCheck("add_item", invalidArgs);
    const domSig = JSON.stringify((domValidation?.errors ?? []).map((e) => `${e.field}:${e.code}`));
    const toolSig = JSON.stringify(toolValidation.errors.map((e) => `${e.field}:${e.code}`));
    const edgeErrors = Array.isArray(edgeRes?.body?.errors)
      ? /** @type {ValidationIssue[]} */ (edgeRes.body.errors)
      : null;
    const edgeSig = edgeErrors
      ? JSON.stringify(edgeErrors.map((e) => `${e.field}:${e.code}`))
      : toolSig;

    if (domSig === toolSig && toolSig === edgeSig) {
      appState.lastRejectionParity = `IDENTICAL (${toolValidation.errors.length}/${toolValidation.errors.length} errors)`;
    } else {
      appState.lastRejectionParity = "MISMATCH";
    }
    renderParityCounter();
  });

  // Step 4: Probe Conditional Falsification (escalate_incident with severity="critical" missing pager_channel & sla_minutes)
  dom.tryConditionalFalsifyBtn.addEventListener("click", async () => {
    const conditionalInvalidArgs = {
      id: "TASK-001",
      severity: "critical",
      summary: "Primary edge worker returning 502",
    };

    selectHumanAction("escalate_incident");
    const form = getFormElement("escalate_incident");
    let domValidation = null;
    if (form) {
      const idEl = form.elements.namedItem("id");
      const sevEl = form.elements.namedItem("severity");
      const pagerEl = form.elements.namedItem("pager_channel");
      const slaEl = form.elements.namedItem("sla_minutes");
      const sumEl = form.elements.namedItem("summary");
      if (idEl instanceof HTMLInputElement) idEl.value = conditionalInvalidArgs.id;
      if (sevEl instanceof HTMLSelectElement) sevEl.value = conditionalInvalidArgs.severity;
      if (pagerEl instanceof HTMLInputElement) pagerEl.value = "";
      if (slaEl instanceof HTMLInputElement) slaEl.value = "";
      if (sumEl instanceof HTMLInputElement) sumEl.value = conditionalInvalidArgs.summary;

      domValidation = validateActionArgs(
        "escalate_incident",
        coerceFormData("escalate_incident", new FormData(form)),
      );
      form.requestSubmit();
    }

    selectWebMcpTool("escalate_incident");
    dom.argsEditor.value = JSON.stringify(conditionalInvalidArgs, null, 2);
    runRegisteredWebMcpTool("escalate_incident", conditionalInvalidArgs);
    const toolValidation = validateActionArgs("escalate_incident", conditionalInvalidArgs);
    const edgeRes = await runEdgeValidationCheck("escalate_incident", conditionalInvalidArgs);

    const domSig = JSON.stringify((domValidation?.errors ?? []).map((e) => `${e.field}:${e.code}`));
    const toolSig = JSON.stringify(toolValidation.errors.map((e) => `${e.field}:${e.code}`));
    const edgeErrors = Array.isArray(edgeRes?.body?.errors)
      ? /** @type {ValidationIssue[]} */ (edgeRes.body.errors)
      : null;
    const edgeSig = edgeErrors
      ? JSON.stringify(edgeErrors.map((e) => `${e.field}:${e.code}`))
      : toolSig;

    appState.lastRejectionParity =
      domSig === toolSig && toolSig === edgeSig
        ? `CONDITIONAL PARITY (${toolValidation.errors.length} if/then errors)`
        : "CONDITIONAL MISMATCH";
    renderParityCounter();
  });
}

function wireControls() {
  dom.driftToggleBtn.addEventListener("click", () => {
    toggleSchemaDriftMode();
  });

  dom.submitDriftedUrgentBtn.addEventListener("click", () => {
    if (!appState.schemaDriftMode) {
      toggleSchemaDriftMode();
    }
    selectHumanAction("add_item");
    const form = getFormElement("add_item");
    if (!form) return;
    const titleEl = form.elements.namedItem("title");
    const priorityEl = form.elements.namedItem("priority");
    const ownerEl = form.elements.namedItem("owner");
    if (titleEl instanceof HTMLInputElement) titleEl.value = "Drifted UI urgent escalation";
    if (priorityEl instanceof HTMLSelectElement) priorityEl.value = "urgent";
    if (ownerEl instanceof HTMLInputElement) ownerEl.value = "alex";
    form.requestSubmit();
  });

  dom.tabsContainer.addEventListener("keydown", (event) => {
    const tabs = Array.from(dom.tabsContainer.querySelectorAll("[role='tab']"));
    const currentIndex = tabs.findIndex((tab) => tab === document.activeElement);
    if (currentIndex === -1 || tabs.length === 0) return;

    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === -1) return;

    event.preventDefault();
    const targetTab = tabs[nextIndex];
    if (targetTab instanceof HTMLElement && targetTab.dataset.action) {
      selectHumanAction(targetTab.dataset.action);
      targetTab.focus();
    }
  });

  dom.toolSelect.addEventListener("change", () => {
    selectWebMcpTool(dom.toolSelect.value);
  });

  dom.loadToolExampleBtn.addEventListener("click", () => {
    selectWebMcpTool(dom.toolSelect.value);
  });

  dom.copyFormToJsonBtn.addEventListener("click", () => {
    const activeAction = appState.activeHumanAction;
    const form = getFormElement(activeAction);
    if (!form) return;
    const coerced = coerceFormData(activeAction, new FormData(form));
    selectWebMcpTool(activeAction);
    dom.argsEditor.value = JSON.stringify(coerced, null, 2);
  });

  dom.webmcpExecuteBtn.addEventListener("click", () => {
    const toolName = dom.toolSelect.value;
    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(dom.argsEditor.value);
    } catch (err) {
      clearNode(dom.webmcpErrorBox);
      dom.webmcpErrorBox.appendChild(
        createEl("strong", {
          textContent: `JSON syntax error: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
      dom.webmcpErrorBox.hidden = false;
      return;
    }
    runRegisteredWebMcpTool(toolName, parsed);
  });

  dom.edgeValidateBtn.addEventListener("click", async () => {
    clearNode(dom.webmcpErrorBox);
    dom.webmcpErrorBox.hidden = true;

    const toolName = dom.toolSelect.value;
    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(dom.argsEditor.value);
    } catch {
      parsed = dom.argsEditor.value;
    }
    const res = await runEdgeValidationCheck(toolName, parsed);
    const body = res?.body;
    const errors = Array.isArray(body?.errors)
      ? /** @type {Array<{ field: string, code: string, message: string }>} */ (body.errors)
      : null;

    if (res && body && (!body.valid || !body.ok) && errors) {
      dom.webmcpErrorBox.appendChild(
        createEl("strong", { textContent: `Edge /api/validate-action (${res.status}) rejected:` }),
      );
      dom.webmcpErrorBox.appendChild(
        createEl(
          "ul",
          {},
          errors.map((issue) =>
            createEl("li", { textContent: `[${issue.code}] ${issue.field}: ${issue.message}` }),
          ),
        ),
      );
      dom.webmcpErrorBox.hidden = false;
      recordTrace({
        modality: "EDGE API",
        action: toolName,
        ok: false,
        args: parsed,
        beforeHash: typeof body.baselineHash === "string" ? body.baselineHash : hashState(createInitialState()),
        afterHash: typeof body.nextStateHash === "string" ? body.nextStateHash : hashState(createInitialState()),
        errors,
      });
      renderTraceFeed();
    } else if (body?.ok) {
      recordTrace({
        modality: "EDGE API",
        action: toolName,
        ok: true,
        args: body.normalizedArgs ?? parsed,
        beforeHash: typeof body.baselineHash === "string" ? body.baselineHash : hashState(createInitialState()),
        afterHash: typeof body.nextStateHash === "string" ? body.nextStateHash : hashState(createInitialState()),
        errors: [],
      });
      renderTraceFeed();
    }
  });

  // Manual track alignment: copies DOM state to Tool state WITHOUT inflating verifiedParityMatches
  dom.syncToolToDomBtn.addEventListener("click", () => {
    const beforeHash = hashState(appState.toolState);
    appState.toolState = /** @type {BoardState} */ (JSON.parse(JSON.stringify(appState.domState)));
    appState.driftBreakDetected = false;
    recordTrace({
      modality: "MANUAL SYNC",
      action: "sync_tracks",
      ok: true,
      args: { note: "Copied DOM state into Tool track (does not increment verified parity matches)" },
      beforeHash,
      afterHash: hashState(appState.toolState),
      errors: [],
    });
    renderAll();
  });

  dom.confirmResetBtn.addEventListener("click", () => {
    appState.domState = createInitialState();
    appState.toolState = createInitialState();
    appState.domMutations = 0;
    appState.toolInvocations = 0;
    appState.verifiedParityMatches = 0;
    appState.lastRejectionParity = "n/a";
    appState.driftBreakDetected = false;
    appState.traceEvents = [];
    for (const actionName of ACTION_NAMES) {
      resetFormFields(actionName);
    }
    selectWebMcpTool(dom.toolSelect.value || ACTION_NAMES[0]);
    if (dom.resetDialog.open) {
      dom.resetDialog.close();
    }
    renderAll();
  });

  dom.schemaPopover.addEventListener("toggle", (event) => {
    const toggleEv = /** @type {Event & { newState?: string }} */ (event);
    const isOpen = toggleEv.newState === "open";
    dom.schemaPopoverTrigger.setAttribute("aria-expanded", String(isOpen));
  });
}

function highlightStaticCodeBlocks() {
  const staticBlocks = document.querySelectorAll(".dev-blueprint pre.code-view code");
  for (const el of staticBlocks) {
    if (el.id === "blueprint-schema-source") continue;
    highlightElement(/** @type {HTMLElement} */ (el));
  }
}

async function init() {
  setupEmbedBridge();
  highlightStaticCodeBlocks();
  renderDynamicBlueprintSchema();
  setupInvokerCommandsFallback();
  buildHumanForms();
  wireFormStageDelegatedListeners();
  renderSchemaPopover();
  registerWebMcpTools();
  buildWebMcpConsole();
  setupGuidedActions();
  wireControls();
  renderAll();

  const initialForm = getFormElement(appState.activeHumanAction);
  if (initialForm) {
    evaluateNativeVsSchemaParity(initialForm, appState.activeHumanAction);
  }

  try {
    const res = await callEdgeApi("GET", "/api/schema");
    if (res.status === 200) {
      appState.schemaResponseCache = res.body;
      renderWireSnapshots();
    }
  } catch {
    // Offline/static fallback keeps local canonical-schema.js rendering cleanly
  }
}

void init();
