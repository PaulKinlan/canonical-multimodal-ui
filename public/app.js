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
} from "/lib/canonical-schema.js";
import { highlightElement } from "/lib/syntax-highlight.js";

/**
 * Pure DOM element constructor using createElement and textContent.
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {Array<Node | string | null | undefined | false> | Node | string} [children]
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
      for (const [dKey, dVal] of Object.entries(val)) {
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

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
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

// Application dual-track state
const appState = {
  activeHumanAction: ACTION_NAMES[0],
  activeToolName: ACTION_NAMES[0],
  domState: createInitialState(),
  toolState: createInitialState(),
  domMutations: 0,
  toolInvocations: 0,
  verifiedParityMatches: 0,
  lastRejectionParity: "n/a",
  traceEvents: [],
  httpWireLog: [],
  registeredTools: new Map(),
  toolAbortController: new AbortController(),
  schemaResponseCache: null,
};

// DOM References
const dom = {
  tabsContainer: document.getElementById("human-action-tabs"),
  formStage: document.getElementById("human-form-stage"),
  invokerSupportPill: document.getElementById("invoker-support-pill"),
  schemaPopover: document.getElementById("schema-popover"),
  schemaPopoverTrigger: document.getElementById("schema-popover-trigger"),
  popoverActionDesc: document.getElementById("popover-action-desc"),
  popoverActionMeta: document.getElementById("popover-action-meta"),
  taskBoardList: document.getElementById("task-board-list"),
  activeTaskCount: document.getElementById("active-task-count"),
  archivedTaskCount: document.getElementById("archived-task-count"),
  webmcpRuntimePill: document.getElementById("webmcp-runtime-pill"),
  parityCard: document.getElementById("parity-card"),
  parityStatusBadge: document.getElementById("parity-status-badge"),
  domStateHash: document.getElementById("dom-state-hash"),
  toolStateHash: document.getElementById("tool-state-hash"),
  hashEqSymbol: document.getElementById("hash-equality-symbol"),
  domActionCount: document.getElementById("dom-action-count"),
  toolActionCount: document.getElementById("tool-action-count"),
  parityMatchCount: document.getElementById("parity-match-count"),
  rejectionParityStatus: document.getElementById("rejection-parity-status"),
  toolSelect: document.getElementById("webmcp-tool-select"),
  toolAnnotations: document.getElementById("webmcp-tool-annotations"),
  argsEditor: document.getElementById("webmcp-args-editor"),
  webmcpErrorBox: document.getElementById("webmcp-error-box"),
  webmcpExecuteBtn: document.getElementById("webmcp-execute-btn"),
  edgeValidateBtn: document.getElementById("edge-validate-btn"),
  loadToolExampleBtn: document.getElementById("load-tool-example-btn"),
  copyFormToJsonBtn: document.getElementById("copy-form-to-json-btn"),
  traceFeed: document.getElementById("trace-feed"),
  traceCount: document.getElementById("trace-count"),
  wireSchemaView: document.getElementById("wire-schema-view"),
  wireDomSnapshotView: document.getElementById("wire-dom-snapshot-view"),
  wireHttpLogView: document.getElementById("wire-http-log-view"),
  tryHumanSubmitBtn: document.getElementById("try-human-submit"),
  tryWebMcpInvokeBtn: document.getElementById("try-webmcp-invoke"),
  tryValidationErrorBtn: document.getElementById("try-validation-error"),
  syncToolToDomBtn: document.getElementById("sync-tool-to-dom-btn"),
  resetDialog: document.getElementById("reset-board-dialog"),
  confirmResetBtn: document.getElementById("confirm-reset-btn"),
};

/**
 * Polyfill Invoker Commands (commandfor / command) strictly when native HTMLButtonElement.prototype.commandForElement is absent.
 */
function setupInvokerCommandsFallback() {
  const hasNativeInvoker = "commandForElement" in HTMLButtonElement.prototype;
  const hasNativePopover = "popover" in HTMLElement.prototype;

  dom.invokerSupportPill.textContent = hasNativeInvoker
    ? "Invoker Commands: native button[commandfor] active"
    : "Invoker Commands: CommandEvent JS fallback active (native commandForElement absent)";

  if (!globalThis.CommandEvent) {
    globalThis.CommandEvent = class CommandEvent extends Event {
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
    if (!button) return;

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
      target.dispatchEvent(new globalThis.CommandEvent("command", { command, source: button }));
    }
  });
}

function getFormElement(actionName) {
  return document.getElementById(`human-form-${actionName}`);
}

function selectHumanAction(actionName) {
  if (!ACTION_DEFINITIONS[actionName]) return;
  appState.activeHumanAction = actionName;

  for (const tab of dom.tabsContainer.querySelectorAll("[role='tab']")) {
    const isSelected = tab.dataset.action === actionName;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
  }

  for (const form of dom.formStage.querySelectorAll("form.action-form")) {
    form.hidden = form.dataset.action !== actionName;
  }

  renderSchemaPopover();
  renderWireSnapshots();
}

function resetFormFields(actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  const form = getFormElement(actionName);
  if (!action || !form) return;

  for (const field of action.fields) {
    const control = form.elements.namedItem(field.name);
    if (!control) continue;
    if (control instanceof HTMLInputElement && control.type === "checkbox") {
      control.checked = Boolean(field.default);
    } else if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.value = field.default !== undefined ? String(field.default) : "";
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
  if (summary) {
    clearNode(summary);
    summary.hidden = true;
  }
}

function clearFormErrors(form, actionName) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) return;
  for (const field of action.fields) {
    const control = form.elements.namedItem(field.name);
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
  if (summary) {
    clearNode(summary);
    summary.hidden = true;
  }
}

function applyFormErrors(form, actionName, errors, prefixLabel = "Validation rejected:") {
  clearFormErrors(form, actionName);

  const summary = form.querySelector(".error-summary");
  if (summary) {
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

  let firstInvalidControl = null;
  for (const issue of errors) {
    const control = form.elements.namedItem(issue.field);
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
 * Dynamically generate ARIA-accessible semantic HTML forms + declarative WebMCP attributes from ACTION_DEFINITIONS.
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

    const form = createEl("form", {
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
    });

    const metaBar = createEl("div", { className: "form-meta-bar" }, [
      createEl("span", { textContent: `toolname="${action.name}"` }),
      createEl("span", {
        textContent: action.toolautosubmit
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

        const select = createEl("select", {
          id: inputId,
          name: field.name,
          required: field.required,
          "aria-describedby": hintId,
          "aria-errormessage": errId,
          toolparamdescription: field.description,
        });

        if (!field.required) {
          select.appendChild(createEl("option", { value: "", textContent: "-- Keep current --" }));
        }
        for (const optionVal of field.enum) {
          const opt = createEl("option", { value: optionVal, textContent: optionVal });
          if (field.default === optionVal) {
            opt.selected = true;
          }
          select.appendChild(opt);
        }
        group.appendChild(select);
      } else {
        const label = createEl("label", { for: inputId }, [
          field.label,
          field.required ? createEl("span", { className: "req-mark", textContent: "*required" }) : null,
        ]);
        group.appendChild(label);
        group.appendChild(hint);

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
      const formData = new FormData(form);
      const args = coerceFormData(actionName, formData);
      const outcome = handleHumanSubmission(actionName, args);

      if (event.agentInvoked && typeof event.respondWith === "function") {
        event.respondWith(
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

  // Sync :user-invalid and aria-invalid per modern-web-guidance (blur sets, input clears)
  const syncFieldState = (target) => {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    const form = target.closest("form.action-form");
    if (!form) return;
    const actionName = form.dataset.action;
    if (!actionName) return;
    const isNativeUserInvalidSupported = CSS.supports("selector(:user-invalid)");
    const invalid = isNativeUserInvalidSupported
      ? target.matches(":user-invalid")
      : !target.checkValidity();

    if (invalid) {
      target.setAttribute("aria-invalid", "true");
      target.classList.add("user-invalid-fallback");
      const errEl = document.getElementById(`err-${actionName}-${target.name}`);
      if (errEl && errEl.hidden) {
        errEl.textContent = target.validationMessage || "Invalid field value.";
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
    const cmd = event.command;
    const source = event.source;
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
        appState.activeHumanAction === "assign_owner" ? "assign_owner" : "update_priority";
      selectHumanAction(targetAction);
      const form = getFormElement(targetAction);
      const idInput = form?.elements.namedItem("id");
      if (idInput instanceof HTMLInputElement) {
        idInput.value = taskId;
        idInput.focus();
      }
      selectWebMcpTool(targetAction);
      try {
        const parsed = JSON.parse(dom.argsEditor.value);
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

  for (const [term, def] of metaEntries) {
    dom.popoverActionMeta.appendChild(createEl("dt", { textContent: term }));
    dom.popoverActionMeta.appendChild(createEl("dd", { textContent: def }));
  }
}

/**
 * Execute a Human DOM form submission against domState.
 */
function handleHumanSubmission(actionName, args) {
  const form = getFormElement(actionName);
  const beforeHash = hashState(appState.domState);
  const outcome = executeAction(appState.domState, actionName, args);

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

function recordTrace(entry) {
  appState.traceEvents.unshift(entry);
  if (appState.traceEvents.length > 24) {
    appState.traceEvents.length = 24;
  }
}

/**
 * Register all tools derived from ACTION_DEFINITIONS using native WebMCP modelContext or an in-page polyfill.
 */
function registerWebMcpTools() {
  appState.toolAbortController.abort();
  appState.toolAbortController = new AbortController();
  appState.registeredTools.clear();

  const tools = deriveWebMcpTools();
  const nativeContext =
    typeof document.modelContext === "object" && document.modelContext !== null
      ? document.modelContext
      : typeof navigator.modelContext === "object" && navigator.modelContext !== null
        ? navigator.modelContext
        : null;

  const hasNativeRegisterTool = Boolean(
    nativeContext && typeof nativeContext.registerTool === "function",
  );

  // In-page WebMCP polyfill registry mirrors the native registerTool(tool, { signal }) contract.
  const polyfillContext = {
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
  };

  if (!hasNativeRegisterTool) {
    try {
      if (!("modelContext" in navigator)) {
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
    if (hasNativeRegisterTool) {
      Promise.resolve(
        nativeContext.registerTool(toolDescriptor, { signal: appState.toolAbortController.signal }),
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
    dom.webmcpRuntimePill.textContent = `registerTool Polyfill Active (${tools.length} tools)`;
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
      displayItem.priority === "critical"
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

  dom.parityCard.classList.remove("is-matched", "is-diverged");
  if (matched) {
    dom.parityCard.classList.add("is-matched");
    dom.parityStatusBadge.textContent =
      appState.domMutations === 0 && appState.toolInvocations === 0
        ? "INITIAL PARITY (SEED)"
        : "BYTE-IDENTICAL PARITY";
  } else {
    dom.parityCard.classList.add("is-diverged");
    dom.parityStatusBadge.textContent = "TRACKS OFFSET — INVOKE MATCHING ACTION";
  }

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
        textContent: "No executions yet. Use '3 Things To Try' or submit either interface.",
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

function renderWireSnapshots() {
  const schemaData = appState.schemaResponseCache ?? {
    source: "local-module",
    webMcpTools: deriveWebMcpTools(),
    jsonSchema: deriveJsonSchema(),
  };
  dom.wireSchemaView &&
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

  dom.wireDomSnapshotView &&
    highlightElement(
      dom.wireDomSnapshotView,
      [
        `// Generated <form> DOM for active action "${appState.activeHumanAction}"`,
        markup,
        "",
        `// Parity Snapshot (${domHash === toolHash ? "DOM === TOOL" : "DOM !== TOOL"})`,
        JSON.stringify(
          {
            domHash,
            toolHash,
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

async function callEdgeApi(method, path, body = undefined) {
  const init = {
    method,
    headers: { Accept: "application/json" },
  };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const response = await fetch(path, init);
  const responseBody = await response.json();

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

function runRegisteredWebMcpTool(toolName, args) {
  const registered = appState.registeredTools.get(toolName);
  if (registered && typeof registered.execute === "function") {
    return registered.execute(args);
  }
  return handleWebMcpExecution(toolName, args);
}

/**
 * 3 Things To Try Handlers
 */
function setupGuidedActions() {
  const demoArgs = {
    title: "Verify WebMCP parity",
    priority: "high",
    owner: "alex",
  };

  // Thing 1: Submit Form as Human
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

  // Thing 2: Invoke Same Action via JSON WebMCP
  dom.tryWebMcpInvokeBtn.addEventListener("click", async () => {
    const toolName = dom.toolSelect.value || "add_item";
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

  // Thing 3: Trigger Schema Validation Error & Watch Both Reject Identically
  dom.tryValidationErrorBtn.addEventListener("click", async () => {
    const invalidArgs = {
      title: "ab",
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
    const edgeSig = edgeRes?.body?.errors
      ? JSON.stringify(edgeRes.body.errors.map((e) => `${e.field}:${e.code}`))
      : toolSig;

    if (domSig === toolSig && toolSig === edgeSig) {
      appState.lastRejectionParity = `IDENTICAL (${toolValidation.errors.length}/${toolValidation.errors.length} errors)`;
    } else {
      appState.lastRejectionParity = "MISMATCH";
    }
    renderParityCounter();
  });
}

function wireControls() {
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
    let parsed;
    try {
      parsed = JSON.parse(dom.argsEditor.value);
    } catch {
      parsed = dom.argsEditor.value;
    }
    const res = await runEdgeValidationCheck(toolName, parsed);
    if (res?.body && (!res.body.valid || !res.body.ok) && Array.isArray(res.body.errors)) {
      dom.webmcpErrorBox.appendChild(
        createEl("strong", { textContent: `Edge /api/validate-action (${res.status}) rejected:` }),
      );
      dom.webmcpErrorBox.appendChild(
        createEl(
          "ul",
          {},
          res.body.errors.map((issue) =>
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
        beforeHash: res.body.baselineHash ?? hashState(createInitialState()),
        afterHash: res.body.nextStateHash ?? hashState(createInitialState()),
        errors: res.body.errors,
      });
      renderTraceFeed();
    } else if (res?.body?.ok) {
      recordTrace({
        modality: "EDGE API",
        action: toolName,
        ok: true,
        args: res.body.normalizedArgs ?? parsed,
        beforeHash: res.body.baselineHash ?? hashState(createInitialState()),
        afterHash: res.body.nextStateHash ?? hashState(createInitialState()),
        errors: [],
      });
      renderTraceFeed();
    }
  });

  dom.syncToolToDomBtn.addEventListener("click", () => {
    appState.toolState = JSON.parse(JSON.stringify(appState.domState));
    appState.verifiedParityMatches += 1;
    renderAll();
  });

  dom.confirmResetBtn.addEventListener("click", () => {
    appState.domState = createInitialState();
    appState.toolState = createInitialState();
    appState.domMutations = 0;
    appState.toolInvocations = 0;
    appState.verifiedParityMatches = 0;
    appState.lastRejectionParity = "n/a";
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
    const isOpen = event.newState === "open";
    dom.schemaPopoverTrigger.setAttribute("aria-expanded", String(isOpen));
  });
}

function highlightStaticCodeBlocks() {
  const staticBlocks = document.querySelectorAll(".dev-blueprint pre.code-view code");
  for (const codeEl of staticBlocks) {
    highlightElement(codeEl);
  }
}

async function init() {
  highlightStaticCodeBlocks();
  setupInvokerCommandsFallback();
  buildHumanForms();
  renderSchemaPopover();
  registerWebMcpTools();
  buildWebMcpConsole();
  setupGuidedActions();
  wireControls();
  renderAll();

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

init();
