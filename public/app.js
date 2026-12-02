import {
  ACTION_DEFINITIONS,
  ACTION_NAMES,
  AGENT_PRESETS,
  DRIFT_SPECS,
  coerceFormData,
  createInitialState,
  deriveJsonSchema,
  deriveWebMcpTools,
  executeAction,
  hashState,
  validateActionArgs,
  validateDriftedAgentCall,
} from "./lib/canonical-schema.js";
import { highlightElement } from "./lib/syntax-highlight.js";

/**
 * @typedef {import('./lib/canonical-schema.d.ts').OrderState} OrderState
 * @typedef {import('./lib/canonical-schema.d.ts').ActionDefinition} ActionDefinition
 * @typedef {import('./lib/canonical-schema.d.ts').FieldDefinition} FieldDefinition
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
 * Pure DOM element constructor using createElement and textContent only.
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
 * Serialize a DOM Element tree cleanly for the inspector by walking attributes and children.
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

const initialOrderState = createInitialState();
const initialHash = hashState(initialOrderState);

/** @type {{
 *   activeHumanAction: string,
 *   activeToolName: string,
 *   orderState: OrderState,
 *   domHash: string,
 *   toolHash: string,
 *   lastDriver: "seed" | "human" | "agent",
 *   domMutations: number,
 *   toolInvocations: number,
 *   verifiedParityMatches: number,
 *   lastRejectionParity: string,
 *   schemaDriftMode: boolean,
 *   driftBreakDetected: boolean,
 *   pendingPromptLabel: string | null,
 *   traceEvents: TraceEntry[],
 *   httpWireLog: HttpWireEntry[],
 *   registeredTools: Map<string, RegisteredToolDescriptor>,
 *   toolAbortController: AbortController,
 *   schemaResponseCache: Record<string, unknown> | null
 * }} */
const appState = {
  activeHumanAction: ACTION_NAMES[0],
  activeToolName: ACTION_NAMES[0],
  orderState: initialOrderState,
  domHash: initialHash,
  toolHash: initialHash,
  lastDriver: "seed",
  domMutations: 0,
  toolInvocations: 0,
  verifiedParityMatches: 0,
  lastRejectionParity: "synced",
  schemaDriftMode: false,
  driftBreakDetected: false,
  pendingPromptLabel: null,
  traceEvents: [],
  httpWireLog: [],
  registeredTools: new Map(),
  toolAbortController: new AbortController(),
  schemaResponseCache: null,
};

const dom = {
  // Order card
  orderStatusBadge: requireEl("order-status-badge"),
  orderDeliveredTag: requireEl("order-delivered-tag"),
  orderResolutionBanner: requireEl("order-resolution-banner"),
  orderResolutionLead: requireEl("order-resolution-lead"),
  orderResolutionText: requireEl("order-resolution-text"),
  lastDriverPill: requireEl("last-driver-pill"),
  orderLiveHash: requireEl("order-live-hash"),
  orderItemsTbody: requireEl("order-items-tbody"),
  orderTicketsBar: requireEl("order-tickets-bar"),
  orderTicketsList: requireEl("order-tickets-list"),

  // Human form pane
  tabsContainer: requireEl("human-action-tabs"),
  formStage: requireEl("human-form-stage"),
  invokerSupportPill: requireEl("invoker-support-pill"),
  driftWarningBanner: requireEl("drift-warning-banner"),
  driftBannerDetail: requireEl("drift-banner-detail"),
  nativeParityStrip: requireEl("native-parity-strip"),
  schemaPopover: requireEl("schema-popover"),
  schemaPopoverTrigger: requireTypedEl("schema-popover-trigger", HTMLButtonElement),
  popoverActionDesc: requireEl("popover-action-desc"),
  popoverActionMeta: requireEl("popover-action-meta"),

  // WebMCP comparator pane
  webmcpRuntimePill: requireEl("webmcp-runtime-pill"),
  parityDriftCard: requireEl("parity-drift-card"),
  driftStatusDot: requireEl("drift-status-dot"),
  driftStatusTitle: requireEl("drift-status-title"),
  driftStatusDesc: requireEl("drift-status-desc"),
  driftToggleBtn: requireTypedEl("drift-toggle-btn", HTMLButtonElement),
  driftDiffBox: requireEl("drift-diff-box"),
  driftUiSpec: requireEl("drift-ui-spec"),
  driftAgentSpec: requireEl("drift-agent-spec"),
  agentPresetList: requireEl("agent-preset-list"),
  agentResultCard: requireEl("agent-result-card"),
  agentResultLabel: requireEl("agent-result-label"),
  agentHttpBadge: requireEl("agent-http-badge"),
  agentResultSummary: requireEl("agent-result-summary"),
  agentPayloadCode: requireEl("agent-payload-code"),

  // Manual WebMCP console
  toolSelect: requireTypedEl("webmcp-tool-select", HTMLSelectElement),
  toolAnnotations: requireEl("webmcp-tool-annotations"),
  argsEditor: requireTypedEl("webmcp-args-editor", HTMLTextAreaElement),
  webmcpErrorBox: requireEl("webmcp-error-box"),
  webmcpExecuteBtn: requireTypedEl("webmcp-execute-btn", HTMLButtonElement),
  edgeValidateBtn: requireTypedEl("edge-validate-btn", HTMLButtonElement),
  loadToolExampleBtn: requireTypedEl("load-tool-example-btn", HTMLButtonElement),
  copyFormToJsonBtn: requireTypedEl("copy-form-to-json-btn", HTMLButtonElement),

  // Under-the-hood drawer
  drawerParityPill: requireEl("drawer-parity-pill"),
  parityCard: requireEl("parity-card"),
  parityStatusBadge: requireEl("parity-status-badge"),
  domStateHash: requireEl("dom-state-hash"),
  toolStateHash: requireEl("tool-state-hash"),
  hashEqSymbol: requireEl("hash-equality-symbol"),
  domActionCount: requireEl("dom-action-count"),
  toolActionCount: requireEl("tool-action-count"),
  parityMatchCount: requireEl("parity-match-count"),
  rejectionParityStatus: requireEl("rejection-parity-status"),
  traceFeed: requireTypedEl("trace-feed", HTMLOListElement),
  traceCount: requireEl("trace-count"),
  wireSchemaView: requireEl("wire-schema-view"),
  wireDomSnapshotView: requireEl("wire-dom-snapshot-view"),
  wireHttpLogView: requireEl("wire-http-log-view"),
  blueprintSchemaSource: requireEl("blueprint-schema-source"),

  // Reset modal
  resetDialog: requireTypedEl("reset-order-dialog", HTMLDialogElement),
  confirmResetBtn: requireTypedEl("confirm-reset-btn", HTMLButtonElement),
};

/**
 * Configure iframe embed compact mode and ResizeObserver height bridge (`aifocus:lab-height`).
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
 * Polyfill Invoker Commands (commandfor / command) when native HTMLButtonElement.prototype.commandForElement is absent.
 */
function setupInvokerCommandsFallback() {
  const hasNativeInvoker = "commandForElement" in HTMLButtonElement.prototype;
  const hasNativePopover = "popover" in HTMLElement.prototype;

  dom.invokerSupportPill.textContent = hasNativeInvoker
    ? "Invoker Commands: native button[commandfor] active"
    : "Invoker Commands: CommandEvent JS fallback active";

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
 * Resolve the effective field list rendered into the HTML form, applying DRIFT_SPECS when Parity Drift Mode is ON.
 * @param {string} actionName
 * @returns {Array<{ field: FieldDefinition, canonicalName: string, isRenamed: boolean, isAdded: boolean, forcedRequired: boolean }>}
 */
function getEffectiveFormFields(actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) return [];
  const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;

  /** @type {Array<{ field: FieldDefinition, canonicalName: string, isRenamed: boolean, isAdded: boolean, forcedRequired: boolean }>} */
  const list = action.fields.map((field) => {
    const renamed = drift?.renamedFields[field.name];
    const forcedRequired = Boolean(drift?.alwaysRequireExistingFields?.includes(field.name));
    if (!renamed && !forcedRequired) {
      return {
        field,
        canonicalName: field.name,
        isRenamed: false,
        isAdded: false,
        forcedRequired: false,
      };
    }
    return {
      field: {
        ...field,
        name: renamed ?? field.name,
        required: forcedRequired ? true : field.required,
        visibleWhen: forcedRequired ? undefined : field.visibleWhen,
      },
      canonicalName: field.name,
      isRenamed: Boolean(renamed),
      isAdded: false,
      forcedRequired,
    };
  });

  if (drift && drift.addedRequiredFields.length > 0) {
    for (const added of drift.addedRequiredFields) {
      list.push({
        field: added,
        canonicalName: added.name,
        isRenamed: false,
        isAdded: true,
        forcedRequired: true,
      });
    }
  }

  return list;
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
 * Show/hide conditional form fields based on `visibleWhen` and keep `disabled`/`required` aligned.
 * @param {HTMLFormElement} form
 * @param {string} actionName
 */
function syncConditionalFields(form, actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) return;
  const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;

  const conditionalGroups = form.querySelectorAll(".field-group[data-visible-field]");
  for (const el of conditionalGroups) {
    const group = /** @type {HTMLElement} */ (el);
    const controllerCanonical = group.dataset.visibleField ?? "";
    const expectedVal = group.dataset.visibleEquals ?? "";
    const controllerName = drift?.renamedFields[controllerCanonical] ?? controllerCanonical;
    const controllerEl = form.elements.namedItem(controllerName);
    let currentVal = "";
    if (controllerEl instanceof HTMLInputElement || controllerEl instanceof HTMLSelectElement) {
      currentVal = controllerEl.value;
    }

    const shouldShow = currentVal === expectedVal;
    group.hidden = !shouldShow;

    const fieldName = group.dataset.fieldName ?? "";
    const inputEl = form.elements.namedItem(fieldName);
    if (inputEl instanceof HTMLInputElement || inputEl instanceof HTMLSelectElement) {
      inputEl.disabled = !shouldShow;
      inputEl.required = shouldShow;
      if (!shouldShow) {
        inputEl.setCustomValidity("");
        inputEl.removeAttribute("aria-invalid");
        inputEl.classList.remove("user-invalid-fallback");
        const errEl = document.getElementById(`err-${actionName}-${fieldName}`);
        if (errEl) {
          errEl.textContent = "";
          errEl.hidden = true;
        }
      }
    }
  }
}

/**
 * Extract canonical FormData args from a form, translating drifted UI v2 field names back to canonical keys
 * so the Human Form still updates the live order even when drifted, while flagging drift against WebMCP.
 * @param {HTMLFormElement} form
 * @param {string} actionName
 */
function extractFormSubmissionArgs(form, actionName) {
  const fd = new FormData(form);
  if (!appState.schemaDriftMode) {
    return {
      rawFormArgs: coerceFormData(actionName, fd),
      canonicalArgs: coerceFormData(actionName, fd),
      usedDriftedUi: false,
    };
  }

  const drift = DRIFT_SPECS[actionName];
  /** @type {Record<string, unknown>} */
  const rawRecord = {};
  for (const [k, v] of fd.entries()) {
    rawRecord[k] = typeof v === "string" ? v.trim() : v;
  }

  /** @type {Record<string, unknown>} */
  const mappedRecord = { ...rawRecord };
  if (drift) {
    for (const [canonicalName, driftedName] of Object.entries(drift.renamedFields)) {
      if (driftedName in mappedRecord) {
        mappedRecord[canonicalName] = mappedRecord[driftedName];
        delete mappedRecord[driftedName];
      }
    }
    for (const added of drift.addedRequiredFields) {
      delete mappedRecord[added.name];
    }
  }

  return {
    rawFormArgs: rawRecord,
    canonicalArgs: coerceFormData(actionName, mappedRecord),
    usedDriftedUi: true,
  };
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
  renderDriftBannerForAction(actionName);

  const activeForm = getFormElement(actionName);
  if (activeForm) {
    syncConditionalFields(activeForm, actionName);
    evaluateNativeVsSchemaParity(activeForm, actionName);
  }
  renderWireSnapshots();
}

/**
 * Populate a Human Form's controls from a canonical args object so users see 1:1 mapping
 * when an AI agent drives the page via WebMCP.
 * @param {string} actionName
 * @param {Record<string, unknown>} args
 */
function syncFormFromCanonicalArgs(actionName, args) {
  const form = getFormElement(actionName);
  const action = ACTION_DEFINITIONS[actionName];
  if (!form || !action) return;
  const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;

  for (const field of action.fields) {
    const controlName = drift?.renamedFields[field.name] ?? field.name;
    const control = form.elements.namedItem(controlName);
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) continue;
    const val = args[field.name];
    if (val !== undefined && val !== null) {
      control.value = String(val);
    } else if (!field.required) {
      control.value = "";
    }
  }

  syncConditionalFields(form, actionName);
  evaluateNativeVsSchemaParity(form, actionName);
}

/**
 * @param {string} actionName
 */
function resetFormFields(actionName) {
  const form = getFormElement(actionName);
  if (!form) return;
  const fields = getEffectiveFormFields(actionName);

  for (const item of fields) {
    const field = item.field;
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

  syncConditionalFields(form, actionName);
  evaluateNativeVsSchemaParity(form, actionName);
}

/**
 * @param {HTMLFormElement} form
 * @param {string} actionName
 */
function clearFormErrors(form, actionName) {
  for (const item of getEffectiveFormFields(actionName)) {
    const field = item.field;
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
  const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;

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
    const controlName = drift?.renamedFields[issue.field] ?? issue.field;
    const control = form.elements.namedItem(controlName);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity(issue.message);
    }
    if (control instanceof HTMLElement) {
      control.setAttribute("aria-invalid", "true");
      control.classList.add("user-invalid-fallback");
      if (!firstInvalidControl) firstInvalidControl = control;
    }
    const errEl = document.getElementById(`err-${actionName}-${controlName}`);
    if (errEl) {
      errEl.textContent = `${issue.message} (${issue.code})`;
      errEl.hidden = false;
    }
  }

  return firstInvalidControl;
}

/**
 * Compare native HTML5 `form.checkValidity()` against canonical `validateActionArgs()`.
 * @param {HTMLFormElement} form
 * @param {string} actionName
 */
function evaluateNativeVsSchemaParity(form, actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) return;

  for (const item of getEffectiveFormFields(actionName)) {
    const control = form.elements.namedItem(item.field.name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity("");
    }
  }

  const rawNativeValid = form.checkValidity();
  const { canonicalArgs } = extractFormSubmissionArgs(form, actionName);
  const schemaValidation = validateActionArgs(actionName, canonicalArgs);
  const schemaValid = schemaValidation.valid;
  const diverged = rawNativeValid !== schemaValid;

  if (appState.schemaDriftMode) {
    dom.nativeParityStrip.textContent = `PARITY DRIFT ACTIVE — UI form expects v2 fields while decoupled WebMCP tool still emits v1 schema.`;
  } else if (diverged) {
    const codes = schemaValidation.errors.map((e) => `${e.field}:${e.code}`).join(", ");
    dom.nativeParityStrip.textContent = `Native checkValidity()=${rawNativeValid} vs canonical validateActionArgs()=${schemaValid} [${codes}] — bridged via setCustomValidity().`;
  } else {
    dom.nativeParityStrip.textContent = `Native HTML5 form.checkValidity()=${rawNativeValid} matches canonical validateActionArgs()=${schemaValid} for ${actionName}.`;
  }
  dom.nativeParityStrip.classList.toggle("is-diverged", diverged || appState.schemaDriftMode);

  const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;
  for (const issue of schemaValidation.errors) {
    const controlName = drift?.renamedFields[issue.field] ?? issue.field;
    const control = form.elements.namedItem(controlName);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.setCustomValidity(issue.message);
    }
  }
}

/**
 * Dynamically generate ARIA-accessible semantic HTML forms + declarative WebMCP attributes
 * from ACTION_DEFINITIONS (with conditional visibleWhen fields and Parity Drift mutations when active).
 */
function buildHumanForms() {
  clearNode(dom.tabsContainer);
  clearNode(dom.formStage);

  for (const actionName of ACTION_NAMES) {
    const action = ACTION_DEFINITIONS[actionName];
    const isActive = actionName === appState.activeHumanAction;

    const tabBtn = createEl("button", {
      type: "button",
      role: "tab",
      className: "tab-btn",
      id: `tab-${actionName}`,
      "aria-selected": String(isActive),
      "aria-controls": `human-form-${actionName}`,
      tabindex: isActive ? "0" : "-1",
      commandfor: "human-form-stage",
      command: "--select-action",
      dataset: { action: actionName },
      textContent: action.label,
    });
    dom.tabsContainer.appendChild(tabBtn);

    const form = /** @type {HTMLFormElement} */ (
      createEl("form", {
        className: "action-form",
        id: `human-form-${actionName}`,
        method: "post",
        action: "/api/validate-action",
        novalidate: true,
        hidden: !isActive,
        dataset: { action: actionName },
        toolname: action.name,
        tooldescription: action.description,
        toolautosubmit: action.toolautosubmit ? true : false,
      })
    );

    const metaBar = createEl("div", { className: "form-meta-bar" }, [
      createEl("span", { textContent: `<form toolname="${action.name}">` }),
      createEl("span", {
        textContent: appState.schemaDriftMode
          ? "DRIFTED UI v2 (sync broken)"
          : action.conditionalRules?.length
            ? "Conditional if/then fields active"
            : "Single-source schema synced",
      }),
    ]);
    form.appendChild(metaBar);

    const effectiveFields = getEffectiveFormFields(actionName);
    for (const item of effectiveFields) {
      const field = item.field;
      const inputId = `field-${actionName}-${field.name}`;
      const hintId = `hint-${actionName}-${field.name}`;
      const errId = `err-${actionName}-${field.name}`;
      const isDrifted = item.isRenamed || item.isAdded || item.forcedRequired;
      const isConditional = Boolean(field.visibleWhen);

      /** @type {Record<string, string>} */
      const groupDataset = { fieldName: field.name };
      if (field.visibleWhen) {
        groupDataset.visibleField = field.visibleWhen.field;
        groupDataset.visibleEquals = String(field.visibleWhen.equals);
      }

      const groupClasses = ["field-group"];
      if (isConditional) groupClasses.push("is-conditional");
      if (isDrifted) groupClasses.push("is-drifted-field");

      const group = createEl("div", {
        className: groupClasses.join(" "),
        dataset: groupDataset,
      });

      const labelChildren = [
        field.label,
        field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        isConditional
          ? createEl("span", {
              className: "conditional-tag",
              textContent: `if ${field.visibleWhen?.field}="${String(field.visibleWhen?.equals)}"`,
            })
          : null,
        isDrifted
          ? createEl("span", {
              className: "drifted-field-tag",
              textContent: item.isRenamed
                ? `DRIFT: renamed from ${item.canonicalName}`
                : item.isAdded
                  ? "DRIFT: UI-only required field"
                  : "DRIFT: now always required",
            })
          : null,
      ];

      const label = createEl("label", { for: inputId }, labelChildren);
      const hint = createEl("span", {
        id: hintId,
        className: "field-hint",
        textContent: field.description,
      });

      group.appendChild(label);
      group.appendChild(hint);

      if (Array.isArray(field.enum)) {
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
        for (const optionVal of field.enum) {
          const optLabel = field.enumLabels?.[optionVal] ?? optionVal;
          const opt = /** @type {HTMLOptionElement} */ (
            createEl("option", { value: optionVal, textContent: optLabel })
          );
          if (field.default === optionVal) {
            opt.selected = true;
          }
          select.appendChild(opt);
        }
        group.appendChild(select);
      } else if (field.type === "integer") {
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
        const input = createEl("input", {
          type: "text",
          id: inputId,
          name: field.name,
          value: field.default !== undefined ? String(field.default) : "",
          placeholder: field.placeholder ?? "",
          required: field.required,
          minlength: typeof field.minLength === "number" && field.minLength > 0 ? field.minLength : undefined,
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
      syncConditionalFields(form, actionName);
      evaluateNativeVsSchemaParity(form, actionName);
      const { rawFormArgs, canonicalArgs, usedDriftedUi } = extractFormSubmissionArgs(form, actionName);
      const outcome = handleHumanSubmission(actionName, canonicalArgs, rawFormArgs, usedDriftedUi);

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

    syncConditionalFields(form, actionName);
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

    syncConditionalFields(form, actionName);
    evaluateNativeVsSchemaParity(form, actionName);

    const { canonicalArgs } = extractFormSubmissionArgs(form, actionName);
    const validation = validateActionArgs(actionName, canonicalArgs);
    const drift = appState.schemaDriftMode ? DRIFT_SPECS[actionName] : undefined;
    const canonicalFieldName =
      Object.entries(drift?.renamedFields ?? {}).find(([, drifted]) => drifted === target.name)?.[0] ??
      target.name;
    const fieldIssue = validation.errors.find((e) => e.field === canonicalFieldName);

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
    ["toolautosubmit", action.toolautosubmit ? "true (safe reversible exchange)" : "omitted (review required)"],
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
 * Update drift diff summary for the currently active action.
 * @param {string} actionName
 */
function renderDriftBannerForAction(actionName) {
  const drift = DRIFT_SPECS[actionName] ?? DRIFT_SPECS.request_refund;
  dom.driftBannerDetail.textContent = drift.summary;

  const renamedPairs = Object.entries(drift.renamedFields)
    .map(([oldK, newK]) => `${oldK} -> ${newK}`)
    .join(", ");
  const addedNames = [
    ...(drift.alwaysRequireExistingFields ?? []),
    ...drift.addedRequiredFields.map((f) => f.name),
  ];
  dom.driftUiSpec.textContent = [
    renamedPairs ? `Renamed: ${renamedPairs}` : null,
    addedNames.length ? `Required: ${addedNames.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const oldKeys = Object.keys(drift.renamedFields).join(", ");
  dom.driftAgentSpec.textContent = `Sends stale v1 key "${oldKeys}" -> rejected with 400 PARITY_DRIFT_ERROR`;
}

/**
 * Render the live Agent Execution Result panel.
 * @param {{
 *   statusBadge: string,
 *   ok: boolean,
 *   label: string,
 *   summary: string,
 *   payload: unknown
 * }} info
 */
function renderAgentResult(info) {
  dom.agentResultCard.classList.remove("is-ok", "is-error");
  dom.agentHttpBadge.classList.remove("is-ok", "is-error");
  dom.agentResultCard.classList.add(info.ok ? "is-ok" : "is-error");
  dom.agentHttpBadge.classList.add(info.ok ? "is-ok" : "is-error");

  dom.agentResultLabel.textContent = info.label;
  dom.agentHttpBadge.textContent = info.statusBadge;
  dom.agentResultSummary.textContent = info.summary;
  highlightElement(dom.agentPayloadCode, JSON.stringify(info.payload, null, 2), "json");
}

/**
 * Execute a Human Self-Service Form submission against the shared order reducer.
 * @param {string} actionName
 * @param {Record<string, unknown>} canonicalArgs
 * @param {Record<string, unknown>} rawFormArgs
 * @param {boolean} usedDriftedUi
 */
function handleHumanSubmission(actionName, canonicalArgs, rawFormArgs, usedDriftedUi) {
  const form = getFormElement(actionName);
  const prevState = appState.orderState;
  const beforeHash = hashState(prevState);

  // In Drift Mode, ensure drifted UI-only required fields are present on the form
  if (usedDriftedUi) {
    const drift = DRIFT_SPECS[actionName];
    /** @type {ValidationIssue[]} */
    const driftUiErrors = [];
    for (const req of drift?.alwaysRequireExistingFields ?? []) {
      const v = String(rawFormArgs[req] ?? "").trim();
      if (!v) {
        driftUiErrors.push({
          field: req,
          code: "REQUIRED",
          message: `Drifted UI v2 requires ${req} unconditionally.`,
        });
      }
    }
    for (const added of drift?.addedRequiredFields ?? []) {
      const v = String(rawFormArgs[added.name] ?? "").trim();
      if (!v) {
        driftUiErrors.push({
          field: added.name,
          code: "REQUIRED",
          message: `Drifted UI v2 requires ${added.name}.`,
        });
      }
    }
    if (driftUiErrors.length > 0) {
      if (form) {
        const firstInvalid = applyFormErrors(form, actionName, driftUiErrors);
        firstInvalid?.focus();
      }
      recordTrace({
        modality: "DRIFTED UI FORM",
        action: actionName,
        ok: false,
        args: rawFormArgs,
        beforeHash,
        afterHash: beforeHash,
        errors: driftUiErrors,
      });
      renderAll();
      return {
        ok: false,
        state: prevState,
        hash: beforeHash,
        validation: { valid: false, action: actionName, normalizedArgs: {}, errors: driftUiErrors },
        error: driftUiErrors.map((e) => e.message).join(" "),
      };
    }
  }

  const outcome = executeAction(prevState, actionName, canonicalArgs);
  if (!outcome.ok) {
    const errors =
      outcome.validation.errors.length > 0
        ? outcome.validation.errors
        : [{ field: "orderId", code: "DOMAIN_ERROR", message: outcome.error ?? "Execution failed." }];
    if (form) {
      const firstInvalid = applyFormErrors(form, actionName, errors);
      firstInvalid?.focus();
    }
    recordTrace({
      modality: "HUMAN FORM",
      action: actionName,
      ok: false,
      args: canonicalArgs,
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

  appState.orderState = outcome.state;
  appState.lastDriver = "human";
  appState.domMutations += 1;
  appState.domHash = outcome.hash;

  if (usedDriftedUi) {
    // UI v2 updated order state, but decoupled WebMCP tool schema cannot submit the same v2 fields
    appState.driftBreakDetected = true;
    appState.lastRejectionParity = "DRIFTED (UI v2 applied; decoupled WebMCP tool out of sync)";
    renderAgentResult({
      statusBadge: "DRIFT DETECTED",
      ok: false,
      label: `Human UI v2 submitted ${actionName} (WebMCP out of sync)`,
      summary:
        "Human form succeeded with drifted UI v2 fields, while the decoupled WebMCP tool still advertises stale v1 fields. Click any AI Agent request to observe 400 PARITY_DRIFT_ERROR.",
      payload: {
        uiFormV2Payload: rawFormArgs,
        decoupledWebMcpTool: `${actionName} (stale v1 schema)`,
        hashParity: `${appState.domHash} !== ${appState.toolHash}`,
      },
    });
  } else {
    // Verify identical reducer output through JSON path against same pre-state
    const shadowToolOutcome = executeAction(prevState, actionName, outcome.validation.normalizedArgs);
    appState.toolHash = shadowToolOutcome.hash;
    appState.driftBreakDetected = false;
    if (outcome.hash === shadowToolOutcome.hash) {
      appState.verifiedParityMatches += 1;
      appState.lastRejectionParity = "synced (FormData === WebMCP JSON)";
    }
    selectWebMcpTool(actionName);
    dom.argsEditor.value = JSON.stringify(outcome.validation.normalizedArgs, null, 2);
    void runEdgeValidationCheck(actionName, outcome.validation.normalizedArgs, false);
  }

  recordTrace({
    modality: usedDriftedUi ? "DRIFTED UI FORM" : "HUMAN FORM",
    action: actionName,
    ok: true,
    args: usedDriftedUi ? rawFormArgs : outcome.validation.normalizedArgs,
    beforeHash,
    afterHash: outcome.hash,
    errors: [],
  });

  renderAll();
  return outcome;
}

/**
 * Execute a WebMCP tool invocation against the shared order reducer (or fail with 400 PARITY_DRIFT_ERROR when drifted).
 * @param {string} toolName
 * @param {unknown} rawArgs
 * @param {string} [promptLabel]
 */
function handleWebMcpExecution(toolName, rawArgs, promptLabel) {
  clearNode(dom.webmcpErrorBox);
  dom.webmcpErrorBox.hidden = true;

  const prevState = appState.orderState;
  const beforeHash = hashState(prevState);

  // When Parity Drift Mode is ON, the decoupled WebMCP agent sends v1 fields against the drifted UI v2 endpoint -> 400 PARITY_DRIFT_ERROR!
  if (appState.schemaDriftMode) {
    const driftCheck = validateDriftedAgentCall(toolName, rawArgs);
    if (!driftCheck.valid) {
      appState.driftBreakDetected = true;
      appState.lastRejectionParity = "400 PARITY_DRIFT_ERROR (decoupled WebMCP tool failed)";
      const errors = driftCheck.errors;

      dom.webmcpErrorBox.appendChild(
        createEl("strong", { textContent: "400 PARITY_DRIFT_ERROR — Schema Sync Broken:" }),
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

      renderAgentResult({
        statusBadge: "400 PARITY_DRIFT_ERROR",
        ok: false,
        label: promptLabel ? `Agent Prompt -> ${toolName}` : `WebMCP Tool -> ${toolName}`,
        summary: errors[0]?.message ?? "Decoupled WebMCP tool payload rejected by drifted UI v2 contract.",
        payload: {
          status: 400,
          errorCode: "PARITY_DRIFT_ERROR",
          tool: toolName,
          sentStaleV1Args: rawArgs,
          errors,
          fix: 'Click "Restore Single-Source Spec" to re-sync HTML form and WebMCP tool from ACTION_DEFINITIONS.',
        },
      });

      recordTrace({
        modality: "WEBMCP AGENT (DRIFTED)",
        action: toolName,
        ok: false,
        args: rawArgs,
        beforeHash,
        afterHash: beforeHash,
        errors,
      });

      void runEdgeValidationCheck(toolName, rawArgs, true);
      renderAll();
      return {
        ok: false,
        state: prevState,
        hash: beforeHash,
        validation: driftCheck,
        error: errors.map((e) => e.message).join(" "),
      };
    }
  }

  const outcome = executeAction(prevState, toolName, rawArgs);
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

    renderAgentResult({
      statusBadge: "422 VALIDATION_ERROR",
      ok: false,
      label: promptLabel ? `Agent Prompt -> ${toolName}` : `WebMCP Tool -> ${toolName}`,
      summary: outcome.error ?? "Canonical schema rejected tool arguments.",
      payload: {
        status: 422,
        tool: toolName,
        args: rawArgs,
        errors,
      },
    });

    recordTrace({
      modality: "WEBMCP AGENT",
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

  // Mirror validated args into the corresponding Human Form so the reader sees 1:1 field parity
  selectHumanAction(toolName);
  syncFormFromCanonicalArgs(toolName, outcome.validation.normalizedArgs);
  const activeForm = getFormElement(toolName);
  let formShadowHash = outcome.hash;
  if (activeForm) {
    clearFormErrors(activeForm, toolName);
    const formArgs = coerceFormData(toolName, new FormData(activeForm));
    const shadowDomOutcome = executeAction(prevState, toolName, formArgs);
    if (shadowDomOutcome.ok) {
      formShadowHash = shadowDomOutcome.hash;
    }
  }

  appState.orderState = outcome.state;
  appState.lastDriver = "agent";
  appState.toolInvocations += 1;
  appState.toolHash = outcome.hash;
  appState.domHash = formShadowHash;
  appState.driftBreakDetected = false;

  if (appState.domHash === appState.toolHash) {
    appState.verifiedParityMatches += 1;
    appState.lastRejectionParity = "synced (WebMCP JSON === FormData)";
  }

  renderAgentResult({
    statusBadge: `200 OK · ${outcome.state.status}`,
    ok: true,
    label: promptLabel ? `"${promptLabel}" -> ${toolName}` : `WebMCP Tool -> ${toolName}`,
    summary: outcome.state.resolutionBanner,
    payload: {
      status: 200,
      tool: toolName,
      args: outcome.validation.normalizedArgs,
      orderStatus: outcome.state.status,
      stateHash: outcome.hash,
      parity: appState.domHash === appState.toolHash ? "DOM === WEBMCP" : "OFFSET",
    },
  });

  recordTrace({
    modality: "WEBMCP AGENT",
    action: toolName,
    ok: true,
    args: outcome.validation.normalizedArgs,
    beforeHash,
    afterHash: outcome.hash,
    errors: [],
  });

  void runEdgeValidationCheck(toolName, outcome.validation.normalizedArgs, false);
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
 * Register all Harbour Goods WebMCP tools derived from ACTION_DEFINITIONS using native modelContext or polyfill.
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
      if (
        !("modelContext" in navigator) ||
        /** @type {Record<string, unknown>} */ (navAny.modelContext)?.isPolyfill
      ) {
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
        const promptLabel = appState.pendingPromptLabel ?? undefined;
        appState.pendingPromptLabel = null;
        const outcome = handleWebMcpExecution(toolMeta.name, args, promptLabel);
        if (!outcome.ok) {
          return {
            isError: true,
            errors: outcome.validation.errors,
            message: outcome.error,
          };
        }
        return {
          isError: false,
          orderStatus: outcome.state.status,
          hash: outcome.hash,
          appliedCount: outcome.state.appliedCount,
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
        // Native preview flags can reject outside secure contexts
      });
    }
  }

  dom.webmcpRuntimePill.classList.remove("is-native", "is-polyfill");
  if (hasNativeRegisterTool) {
    dom.webmcpRuntimePill.classList.add("is-native");
    dom.webmcpRuntimePill.textContent = `Native modelContext (${tools.length} tools)`;
  } else {
    dom.webmcpRuntimePill.classList.add("is-polyfill");
    dom.webmcpRuntimePill.textContent = `WebMCP Polyfill (${tools.length} tools)`;
  }
}

function buildAgentPresets() {
  clearNode(dom.agentPresetList);
  for (const preset of AGENT_PRESETS) {
    const btn = createEl(
      "button",
      {
        type: "button",
        className: "btn agent-preset-btn",
        id: `preset-${preset.id}`,
        dataset: { presetId: preset.id, action: preset.action },
      },
      [
        createEl("span", { className: "agent-preset-prompt", textContent: `"${preset.prompt}"` }),
        createEl("span", { className: "agent-preset-tool", textContent: preset.action }),
      ],
    );

    btn.addEventListener("click", () => {
      selectWebMcpTool(preset.action);
      dom.argsEditor.value = JSON.stringify(preset.args, null, 2);
      const registered = appState.registeredTools.get(preset.action);
      if (registered && typeof registered.execute === "function") {
        appState.pendingPromptLabel = preset.prompt;
        registered.execute(preset.args);
      } else {
        handleWebMcpExecution(preset.action, preset.args, preset.prompt);
      }
    });

    dom.agentPresetList.appendChild(btn);
  }
}

function buildWebMcpConsole() {
  clearNode(dom.toolSelect);
  for (const tool of deriveWebMcpTools()) {
    dom.toolSelect.appendChild(
      createEl("option", {
        value: tool.name,
        textContent: `${tool.name} — ${ACTION_DEFINITIONS[tool.name]?.label ?? tool.name}`,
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

/**
 * Map item status text to a visual pill class.
 * @param {string} status
 */
function itemStatusClass(status) {
  if (status === "Return Approved") return "pill pill-refund";
  if (status === "Exchange Queued") return "pill pill-exchange";
  if (status === "Under Investigation") return "pill pill-escalated";
  return "pill pill-delivered";
}

function renderOrderCard() {
  const order = appState.orderState;
  const toneClass = `tone-${order.statusTone}`;

  dom.orderStatusBadge.textContent = order.status;
  dom.orderStatusBadge.className = `order-status-badge ${toneClass}`;
  dom.orderDeliveredTag.textContent = order.deliveredLabel;

  dom.orderResolutionBanner.className = `order-resolution-banner ${toneClass}`;
  if (order.statusTone === "refund") {
    dom.orderResolutionLead.textContent = "Return Approved — Prepaid label & refund queued";
  } else if (order.statusTone === "exchange") {
    dom.orderResolutionLead.textContent = "Exchange Queued — Replacement size reserved";
  } else if (order.statusTone === "escalated") {
    dom.orderResolutionLead.textContent = `${order.status} — Priority carrier support ticket open`;
  } else {
    dom.orderResolutionLead.textContent = "Eligible for 30-day self-service returns & exchanges";
  }
  dom.orderResolutionText.textContent = order.resolutionBanner;

  dom.lastDriverPill.classList.remove("is-human", "is-agent");
  if (appState.lastDriver === "agent") {
    dom.lastDriverPill.classList.add("is-agent");
    dom.lastDriverPill.textContent = "Updated via WebMCP Agent";
  } else if (appState.lastDriver === "human") {
    dom.lastDriverPill.classList.add("is-human");
    dom.lastDriverPill.textContent = "Updated via Human Form";
  } else {
    dom.lastDriverPill.textContent = "Seed Order State";
  }

  dom.orderLiveHash.textContent = hashState(order);

  clearNode(dom.orderItemsTbody);
  for (const item of order.items) {
    const swatchClass = item.sku.includes("JKT") ? "product-swatch swatch-jacket" : "product-swatch swatch-beanie";
    const row = createEl("tr", {}, [
      createEl("td", {}, [
        createEl("div", { className: "product-cell" }, [
          createEl("span", { className: swatchClass, "aria-hidden": "true" }),
          createEl("div", {}, [
            createEl("span", { className: "product-name", textContent: item.name }),
            item.note
              ? createEl("span", { className: "product-note", textContent: item.note })
              : null,
          ]),
        ]),
      ]),
      createEl("td", {}, [
        createEl("span", { className: "sku-code", textContent: item.sku }),
        createEl("span", { className: "sku-variant", textContent: item.variant }),
      ]),
      createEl("td", { textContent: String(item.qty) }),
      createEl("td", { className: "price-cell", textContent: `£${item.priceGbp}.00` }),
      createEl("td", {}, [
        createEl("span", { className: itemStatusClass(item.status), textContent: item.status }),
      ]),
    ]);
    dom.orderItemsTbody.appendChild(row);
  }

  clearNode(dom.orderTicketsList);
  if (order.records.length === 0) {
    dom.orderTicketsBar.hidden = true;
  } else {
    dom.orderTicketsBar.hidden = false;
    for (const rec of order.records.slice(0, 4)) {
      dom.orderTicketsList.appendChild(
        createEl("li", {
          className: "ticket-chip",
          textContent: `${rec.ref}: ${rec.summary}`,
        }),
      );
    }
  }
}

function renderParityCounter() {
  const matched = appState.domHash === appState.toolHash && !appState.driftBreakDetected;

  dom.domStateHash.textContent = appState.domHash;
  dom.toolStateHash.textContent = appState.toolHash;
  dom.hashEqSymbol.textContent = matched ? "===" : "!==";

  dom.parityCard.classList.remove("is-matched", "is-diverged");
  dom.drawerParityPill.classList.remove("is-drifted");

  let statusText;
  if (appState.schemaDriftMode || appState.driftBreakDetected) {
    statusText = "PARITY DRIFT — 400 PARITY_DRIFT_ERROR";
    dom.parityCard.classList.add("is-diverged");
    dom.drawerParityPill.classList.add("is-drifted");
    dom.drawerParityPill.textContent = "DRIFT ACTIVE";
  } else if (matched) {
    statusText =
      appState.domMutations === 0 && appState.toolInvocations === 0
        ? "INITIAL PARITY (SEED)"
        : "BYTE-IDENTICAL PARITY";
    dom.parityCard.classList.add("is-matched");
    dom.drawerParityPill.textContent = `PARITY SYNCED · ${appState.domHash.slice(0, 16)}…`;
  } else {
    statusText = "TRACKS OFFSET";
    dom.parityCard.classList.add("is-diverged");
    dom.drawerParityPill.classList.add("is-drifted");
    dom.drawerParityPill.textContent = "TRACKS OFFSET";
  }

  dom.parityStatusBadge.textContent = statusText;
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
        textContent: "No order actions executed yet. Submit a Human Form or click any AI Agent request above.",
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

function renderDynamicBlueprintSchema() {
  const dynamicSnapshot = {
    portal: "Harbour Goods — Order #HG-4821",
    sourceModule: "public/lib/canonical-schema.js",
    actionNames: ACTION_NAMES,
    actions: ACTION_DEFINITIONS,
    derivedJsonSchema: deriveJsonSchema(),
  };
  highlightElement(dom.blueprintSchemaSource, JSON.stringify(dynamicSnapshot, null, 2), "json");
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

  highlightElement(
    dom.wireDomSnapshotView,
    [
      `// Generated <form> DOM for active action "${appState.activeHumanAction}" (driftMode=${appState.schemaDriftMode})`,
      markup,
      "",
      `// Live Order State (${appState.domHash === appState.toolHash ? "DOM === WEBMCP" : "DOM !== WEBMCP"})`,
      JSON.stringify(
        {
          domHash: appState.domHash,
          toolHash: appState.toolHash,
          schemaDriftMode: appState.schemaDriftMode,
          orderState: appState.orderState,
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
  renderOrderCard();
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
 * @param {boolean} [driftMode]
 */
async function runEdgeValidationCheck(action, args, driftMode = false) {
  const payload = driftMode ? { action, args, driftMode: true } : { action, args };
  try {
    return await callEdgeApi("POST", "/api/validate-action", payload);
  } catch (err) {
    appState.httpWireLog.unshift({
      method: "POST",
      path: "/api/validate-action",
      status: "NETWORK_ERROR",
      headers: {},
      requestBody: payload,
      responseBody: { error: err instanceof Error ? err.message : String(err) },
    });
    renderWireSnapshots();
    return null;
  }
}

/**
 * Toggle Parity Drift Mode: breaks sync between UI Form (drifted v2) and decoupled WebMCP tool (stale v1),
 * or restores single-source spec parity across both surfaces at once.
 */
function toggleSchemaDriftMode() {
  appState.schemaDriftMode = !appState.schemaDriftMode;
  const drifted = appState.schemaDriftMode;

  dom.driftToggleBtn.setAttribute("aria-pressed", String(drifted));
  dom.driftToggleBtn.textContent = drifted
    ? "Restore Single-Source Spec"
    : "Simulate Parity Drift (Break Sync)";

  dom.parityDriftCard.classList.toggle("is-drifted", drifted);
  dom.driftStatusDot.classList.toggle("is-drifted", drifted);
  dom.driftStatusDot.classList.toggle("is-synced", !drifted);
  dom.driftWarningBanner.hidden = !drifted;
  dom.driftDiffBox.hidden = !drifted;

  if (drifted) {
    dom.driftStatusTitle.textContent = "Parity Drift Active (Sync Broken)";
    dom.driftStatusDesc.textContent =
      "UI form mutated to v2 field names without updating the decoupled WebMCP tool schema.";
    appState.driftBreakDetected = true;
    appState.lastRejectionParity = "DRIFT ACTIVE (click any agent request for 400 PARITY_DRIFT_ERROR)";
    renderDriftBannerForAction(appState.activeHumanAction);
  } else {
    dom.driftStatusTitle.textContent = "Single-Source Spec Active (Synced)";
    dom.driftStatusDesc.textContent =
      "HTML form inputs and WebMCP tool schemas are derived from one ACTION_DEFINITIONS map.";
    appState.driftBreakDetected = false;
    appState.toolHash = hashState(appState.orderState);
    appState.domHash = appState.toolHash;
    appState.lastRejectionParity = "restored (single-source parity active)";
    clearNode(dom.webmcpErrorBox);
    dom.webmcpErrorBox.hidden = true;
    renderAgentResult({
      statusBadge: "200 SYNC RESTORED",
      ok: true,
      label: "Single-Source Spec Restored",
      summary:
        "Both the Harbour Goods HTML form and the registered WebMCP tools now compile from ACTION_DEFINITIONS again. Click any customer request above to run it cleanly.",
      payload: {
        status: "SYNCED",
        source: "public/lib/canonical-schema.js",
        actions: ACTION_NAMES,
        stateHash: appState.domHash,
      },
    });
  }

  buildHumanForms();
  selectHumanAction(appState.activeHumanAction);
  registerWebMcpTools();
  renderAll();
}

function wireControls() {
  dom.driftToggleBtn.addEventListener("click", () => {
    toggleSchemaDriftMode();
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
    const { canonicalArgs } = extractFormSubmissionArgs(form, activeAction);
    selectWebMcpTool(activeAction);
    dom.argsEditor.value = JSON.stringify(canonicalArgs, null, 2);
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
    const registered = appState.registeredTools.get(toolName);
    if (registered && typeof registered.execute === "function") {
      registered.execute(parsed);
    } else {
      handleWebMcpExecution(toolName, parsed);
    }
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
    const res = await runEdgeValidationCheck(toolName, parsed, appState.schemaDriftMode);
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

  dom.confirmResetBtn.addEventListener("click", () => {
    const fresh = createInitialState();
    const freshHash = hashState(fresh);
    appState.orderState = fresh;
    appState.domHash = freshHash;
    appState.toolHash = freshHash;
    appState.lastDriver = "seed";
    appState.domMutations = 0;
    appState.toolInvocations = 0;
    appState.verifiedParityMatches = 0;
    appState.lastRejectionParity = appState.schemaDriftMode ? "DRIFT ACTIVE" : "synced";
    appState.driftBreakDetected = appState.schemaDriftMode;
    appState.traceEvents = [];

    for (const actionName of ACTION_NAMES) {
      resetFormFields(actionName);
    }
    selectWebMcpTool(dom.toolSelect.value || ACTION_NAMES[0]);

    dom.agentResultCard.classList.remove("is-ok", "is-error");
    dom.agentHttpBadge.classList.remove("is-ok", "is-error");
    dom.agentResultLabel.textContent = "Last WebMCP Tool Invocation";
    dom.agentHttpBadge.textContent = "IDLE";
    dom.agentResultSummary.textContent =
      "Order #HG-4821 restored to Delivered. Click any customer request above to invoke the registered WebMCP tool.";
    highlightElement(dom.agentPayloadCode, "// Waiting for a WebMCP tool call…", "json");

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
  buildAgentPresets();
  buildWebMcpConsole();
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
    // Static fallback keeps local canonical-schema.js rendering cleanly
  }
}

void init();
