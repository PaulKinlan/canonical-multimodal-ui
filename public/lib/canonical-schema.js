/**
 * Single-source declarative action schema, JSON Schema / WebMCP tool derivation,
 * deterministic state reducer, and FNV-1a canonical state hashing.
 *
 * Consumed directly by:
 * - Browser UI & WebMCP registry (`public/app.js`)
 * - Cloudflare Edge Worker (`src/worker.ts`)
 * - Node unit tests (`tests/canonical-schema.test.mjs`)
 */

/** @type {import('./canonical-schema.d.ts').ActionDefinitionMap} */
export const ACTION_DEFINITIONS = Object.freeze({
  add_item: Object.freeze({
    name: "add_item",
    label: "Add Task Item",
    submitLabel: "Add Item",
    description: "Create a new task item in the board state with title, priority, and owner.",
    toolautosubmit: true,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    }),
    exampleArgs: Object.freeze({
      title: "Audit WebMCP form parity",
      priority: "high",
      owner: "alex",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "title",
        label: "Task Title",
        type: "string",
        required: true,
        minLength: 3,
        maxLength: 120,
        default: "",
        placeholder: "e.g. Audit WebMCP form parity",
        description: "Summary of the work item (minimum 3 non-whitespace characters).",
      }),
      Object.freeze({
        name: "priority",
        label: "Priority",
        type: "string",
        required: true,
        enum: Object.freeze(["low", "medium", "high", "critical"]),
        default: "medium",
        description: "Triage severity level: low, medium, high, or critical.",
      }),
      Object.freeze({
        name: "owner",
        label: "Owner Handle",
        type: "string",
        required: true,
        minLength: 2,
        maxLength: 32,
        default: "unassigned",
        placeholder: "e.g. alex",
        description: "Assignee handle (minimum 2 non-whitespace characters, e.g. alex, sam, unassigned).",
      }),
    ]),
  }),

  update_priority: Object.freeze({
    name: "update_priority",
    label: "Update Priority",
    submitLabel: "Update Priority",
    description: "Update the priority level and optional workflow status of an existing task by ID.",
    toolautosubmit: true,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      id: "TASK-001",
      priority: "critical",
      status: "in_progress",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "id",
        label: "Task ID",
        type: "string",
        required: true,
        minLength: 4,
        maxLength: 16,
        pattern: "^TASK-\\d{3,}$",
        default: "TASK-001",
        placeholder: "TASK-001",
        description: "Target task identifier matching TASK-NNN (e.g. TASK-001).",
      }),
      Object.freeze({
        name: "priority",
        label: "New Priority",
        type: "string",
        required: true,
        enum: Object.freeze(["low", "medium", "high", "critical"]),
        default: "high",
        description: "Updated priority level: low, medium, high, or critical.",
      }),
      Object.freeze({
        name: "status",
        label: "Workflow Status",
        type: "string",
        required: false,
        enum: Object.freeze(["open", "in_progress", "done"]),
        default: "",
        description: "Optional workflow status transition (open, in_progress, or done).",
      }),
    ]),
  }),

  assign_owner: Object.freeze({
    name: "assign_owner",
    label: "Assign Owner",
    submitLabel: "Assign Owner",
    description: "Reassign the owner handle and optionally attach a handoff note to an existing task.",
    toolautosubmit: true,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      id: "TASK-002",
      owner: "priya",
      note: "Verify Invoker Commands fallback",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "id",
        label: "Task ID",
        type: "string",
        required: true,
        minLength: 4,
        maxLength: 16,
        pattern: "^TASK-\\d{3,}$",
        default: "TASK-002",
        placeholder: "TASK-002",
        description: "Target task identifier matching TASK-NNN (e.g. TASK-002).",
      }),
      Object.freeze({
        name: "owner",
        label: "Owner Handle",
        type: "string",
        required: true,
        minLength: 2,
        maxLength: 32,
        default: "priya",
        placeholder: "e.g. priya",
        description: "New assignee handle (minimum 2 non-whitespace characters).",
      }),
      Object.freeze({
        name: "note",
        label: "Handoff Note",
        type: "string",
        required: false,
        minLength: 0,
        maxLength: 140,
        default: "",
        placeholder: "Optional context note",
        description: "Optional handoff note stored with the task item.",
      }),
    ]),
  }),

  archive_completed: Object.freeze({
    name: "archive_completed",
    label: "Archive Completed",
    submitLabel: "Archive Completed Items",
    description: "Archive all tasks currently marked done, incrementing the archived counter.",
    toolautosubmit: false,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      confirm: true,
      reason: "sprint-cutoff",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "confirm",
        label: "Confirm Archive",
        type: "boolean",
        required: true,
        default: false,
        description: "Must be true to confirm archiving all completed ('done') tasks.",
      }),
      Object.freeze({
        name: "reason",
        label: "Archive Reason",
        type: "string",
        required: false,
        minLength: 0,
        maxLength: 120,
        default: "sprint-cutoff",
        placeholder: "e.g. sprint-cutoff",
        description: "Optional reason tag recorded in the archive audit log.",
      }),
    ]),
  }),

  escalate_incident: Object.freeze({
    name: "escalate_incident",
    label: "Escalate Incident (Falsification Probe)",
    submitLabel: "Escalate Incident",
    description:
      "Conditional cross-field action: when severity is critical, pager_channel (#slug) and integer sla_minutes (5..60) become required, testing where HTML5 static constraints and JSON Schema if/then diverge.",
    toolautosubmit: false,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      id: "TASK-001",
      severity: "critical",
      pager_channel: "#sev1-oncall",
      sla_minutes: 15,
      summary: "Edge worker returning 502 on primary region",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "id",
        label: "Task ID",
        type: "string",
        required: true,
        minLength: 4,
        maxLength: 16,
        pattern: "^TASK-\\d{3,}$",
        default: "TASK-001",
        placeholder: "TASK-001",
        description: "Target task identifier matching TASK-NNN (e.g. TASK-001).",
      }),
      Object.freeze({
        name: "severity",
        label: "Incident Severity",
        type: "string",
        required: true,
        enum: Object.freeze(["medium", "high", "critical"]),
        default: "critical",
        description:
          "Escalation severity. Selecting 'critical' conditionally requires pager_channel and sla_minutes (5..60).",
      }),
      Object.freeze({
        name: "pager_channel",
        label: "Pager Channel (Required if Critical)",
        type: "string",
        required: false,
        minLength: 2,
        maxLength: 32,
        pattern: "^#[a-z0-9-]+$",
        default: "",
        placeholder: "#sev1-oncall",
        description:
          "On-call channel matching #lowercase-slug. Optional for medium/high; required when severity is critical.",
      }),
      Object.freeze({
        name: "sla_minutes",
        label: "SLA Minutes (5-60, Required if Critical)",
        type: "integer",
        required: false,
        minimum: 5,
        maximum: 60,
        default: "",
        placeholder: "15",
        description:
          "Integer response SLA between 5 and 60 minutes. Optional for medium/high; required when severity is critical.",
      }),
      Object.freeze({
        name: "summary",
        label: "Escalation Summary",
        type: "string",
        required: true,
        minLength: 5,
        maxLength: 140,
        default: "Edge worker returning 502 on primary region",
        placeholder: "Concise incident context",
        description: "Incident summary recorded onto the task note (minimum 5 non-whitespace characters).",
      }),
    ]),
    conditionalRules: Object.freeze([
      Object.freeze({
        when: Object.freeze({ field: "severity", equals: "critical" }),
        requireFields: Object.freeze(["pager_channel", "sla_minutes"]),
        description:
          "When severity === 'critical', both pager_channel and sla_minutes (integer 5..60) are required.",
      }),
    ]),
  }),
});

export const ACTION_NAMES = Object.freeze(Object.keys(ACTION_DEFINITIONS));

/**
 * Anchor a regex pattern to match the entire input string, matching HTML5 `<input pattern>`
 * implicit `^(?:...)$` anchoring semantics so DOM and JS validation never diverge.
 * @param {string} pattern
 * @returns {string}
 */
export function anchorPattern(pattern) {
  const src = String(pattern ?? "");
  if (src.length === 0) return "^$";
  return `^(?:${src})$`;
}

/**
 * Build a Draft 2020-12 JSON Schema object for an action's fields and conditional rules
 * without duplicating schema definitions.
 * @param {import('./canonical-schema.d.ts').ActionDefinition} action
 * @returns {import('./canonical-schema.d.ts').JsonSchemaObject}
 */
function buildInputSchema(action) {
  /** @type {Record<string, import('./canonical-schema.d.ts').JsonSchemaProperty>} */
  const properties = {};
  /** @type {string[]} */
  const required = [];

  for (const field of action.fields) {
    /** @type {import('./canonical-schema.d.ts').JsonSchemaProperty} */
    const prop = {
      type: field.type,
      description: field.description,
    };

    if (typeof field.minLength === "number" && field.minLength > 0) {
      prop.minLength = field.minLength;
    }
    if (typeof field.maxLength === "number") {
      prop.maxLength = field.maxLength;
    }
    if (typeof field.minimum === "number") {
      prop.minimum = field.minimum;
    }
    if (typeof field.maximum === "number") {
      prop.maximum = field.maximum;
    }
    if (typeof field.pattern === "string" && field.pattern.length > 0) {
      prop.pattern = field.pattern;
    }
    if (Array.isArray(field.enum) && field.enum.length > 0) {
      prop.enum = [...field.enum];
    }
    if (field.default !== undefined && field.default !== "") {
      prop.default = field.default;
    }

    properties[field.name] = prop;

    if (field.required) {
      required.push(field.name);
    }
  }

  /** @type {import('./canonical-schema.d.ts').JsonSchemaObject} */
  const schema = {
    type: "object",
    additionalProperties: false,
    properties,
    required,
  };

  if (Array.isArray(action.conditionalRules) && action.conditionalRules.length > 0) {
    if (action.conditionalRules.length === 1) {
      const rule = action.conditionalRules[0];
      schema.if = {
        properties: {
          [rule.when.field]: { const: rule.when.equals },
        },
        required: [rule.when.field],
      };
      schema.then = {
        required: [...rule.requireFields],
      };
    } else {
      schema.allOf = action.conditionalRules.map((rule) => ({
        if: {
          properties: {
            [rule.when.field]: { const: rule.when.equals },
          },
          required: [rule.when.field],
        },
        then: {
          required: [...rule.requireFields],
        },
      }));
    }
  }

  return schema;
}

/**
 * Derive JSON Schema directly from ACTION_DEFINITIONS.
 * When `actionName` is passed, returns that action's standalone input schema.
 * When omitted, returns a unified Draft 2020-12 schema with `$defs` for all actions.
 * @param {string} [actionName]
 * @returns {Record<string, unknown>}
 */
export function deriveJsonSchema(actionName) {
  if (actionName !== undefined) {
    const action = ACTION_DEFINITIONS[actionName];
    if (!action) {
      throw new Error(`Unknown action "${actionName}".`);
    }
    return {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      title: `${action.name}_input`,
      description: action.description,
      ...buildInputSchema(action),
    };
  }

  /** @type {Record<string, import('./canonical-schema.d.ts').JsonSchemaObject>} */
  const defs = {};
  /** @type {Array<Record<string, unknown>>} */
  const oneOf = [];

  for (const name of ACTION_NAMES) {
    const action = ACTION_DEFINITIONS[name];
    defs[name] = buildInputSchema(action);
    oneOf.push({
      type: "object",
      additionalProperties: false,
      properties: {
        action: { const: name },
        args: { $ref: `#/$defs/${name}` },
      },
      required: ["action", "args"],
    });
  }

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "CanonicalMultimodalActionEnvelope",
    description: "Single-source action schema derived from ACTION_DEFINITIONS.",
    $defs: defs,
    oneOf,
  };
}

/**
 * Derive WebMCP imperative tool descriptors (matching navigator.modelContext / document.modelContext registerTool).
 * @returns {import('./canonical-schema.d.ts').WebMcpToolDefinition[]}
 */
export function deriveWebMcpTools() {
  return ACTION_NAMES.map((name) => {
    const action = ACTION_DEFINITIONS[name];
    return {
      name: action.name,
      description: action.description,
      inputSchema: buildInputSchema(action),
      annotations: { ...action.annotations },
    };
  });
}

/**
 * Create a fresh, deterministic initial board state.
 * @returns {import('./canonical-schema.d.ts').BoardState}
 */
export function createInitialState() {
  return {
    items: [
      {
        id: "TASK-001",
        title: "Emit CSP frame-ancestors on edge responses",
        priority: "high",
        status: "open",
        owner: "alex",
        note: "",
      },
      {
        id: "TASK-002",
        title: "Bind Invoker Command fallback to action tabs",
        priority: "medium",
        status: "in_progress",
        owner: "sam",
        note: "",
      },
      {
        id: "TASK-003",
        title: "Verify FNV-1a parity across FormData and JSON",
        priority: "low",
        status: "done",
        owner: "priya",
        note: "Ready to archive",
      },
    ],
    nextSequence: 4,
    archivedCount: 0,
    archiveLog: [],
    appliedCount: 0,
    lastAction: null,
  };
}

/**
 * Coerce a browser/Node FormData object (or entry record) into typed arguments matching ACTION_DEFINITIONS.
 * @param {string} actionName
 * @param {FormData | Record<string, unknown>} formData
 * @returns {Record<string, unknown>}
 */
export function coerceFormData(actionName, formData) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) {
    return {};
  }

  const isFormData = typeof FormData !== "undefined" && formData instanceof FormData;
  /** @type {Record<string, unknown>} */
  const args = {};

  for (const field of action.fields) {
    const raw = isFormData ? formData.get(field.name) : formData[field.name];

    if (field.type === "boolean") {
      args[field.name] = raw === true || raw === "on" || raw === "true";
      continue;
    }

    if (field.type === "integer") {
      if (raw === null || raw === undefined) {
        continue;
      }
      const str = String(raw).trim();
      if (str === "") {
        continue;
      }
      if (/^-?\d+$/.test(str)) {
        args[field.name] = Number.parseInt(str, 10);
      } else {
        // Keep raw value so validateActionArgs reports INVALID_TYPE cleanly
        args[field.name] = str;
      }
      continue;
    }

    if (raw === null || raw === undefined) {
      if (field.required) {
        args[field.name] = "";
      }
      continue;
    }

    const str = String(raw).trim();
    if (!field.required && str === "") {
      // Optional blank input behaves identically to omitted JSON key.
      continue;
    }
    args[field.name] = str;
  }

  return args;
}

/**
 * Validate action arguments identically for both Human FormData submissions and WebMCP JSON calls.
 * @param {string} actionName
 * @param {unknown} rawArgs
 * @returns {import('./canonical-schema.d.ts').ValidationResult}
 */
export function validateActionArgs(actionName, rawArgs) {
  const action = ACTION_DEFINITIONS[actionName];
  if (!action) {
    return {
      valid: false,
      action: String(actionName),
      normalizedArgs: {},
      errors: [
        {
          field: "_action",
          code: "UNKNOWN_ACTION",
          message: `Unknown action "${String(actionName)}". Expected one of: ${ACTION_NAMES.join(", ")}.`,
        },
      ],
    };
  }

  if (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    return {
      valid: false,
      action: action.name,
      normalizedArgs: {},
      errors: [
        {
          field: "_args",
          code: "INVALID_ARGS",
          message: "Action arguments must be a JSON object.",
        },
      ],
    };
  }

  const input = /** @type {Record<string, unknown>} */ (rawArgs);
  /** @type {import('./canonical-schema.d.ts').ValidationIssue[]} */
  const errors = [];
  /** @type {Record<string, string | boolean | number>} */
  const normalizedArgs = {};
  const knownFields = new Set(action.fields.map((f) => f.name));
  /** @type {Map<string, import('./canonical-schema.d.ts').FieldDefinition>} */
  const fieldByName = new Map(action.fields.map((f) => [f.name, f]));

  for (const key of Object.keys(input)) {
    if (!knownFields.has(key)) {
      errors.push({
        field: key,
        code: "INVALID_ARGS",
        message: `Unknown field "${key}" is not declared in "${action.name}" schema.`,
      });
    }
  }

  for (const field of action.fields) {
    const raw = input[field.name];

    if (raw === undefined) {
      if (field.required) {
        errors.push({
          field: field.name,
          code: "REQUIRED",
          message: `${field.label} (${field.name}) is required.`,
        });
      } else if (field.type === "boolean") {
        normalizedArgs[field.name] = Boolean(field.default ?? false);
      } else if (field.type === "string" && !Array.isArray(field.enum) && typeof field.default === "string" && field.default.length > 0) {
        normalizedArgs[field.name] = field.default;
      }
      continue;
    }

    if (field.type === "boolean") {
      if (typeof raw !== "boolean") {
        errors.push({
          field: field.name,
          code: "INVALID_TYPE",
          message: `${field.label} (${field.name}) must be a boolean.`,
        });
        continue;
      }
      if (field.required && raw !== true) {
        errors.push({
          field: field.name,
          code: "MUST_BE_TRUE",
          message: `${field.label} (${field.name}) must be true to proceed.`,
        });
        continue;
      }
      normalizedArgs[field.name] = raw;
      continue;
    }

    if (field.type === "integer") {
      if (raw === "" && !field.required) {
        continue;
      }
      if (typeof raw !== "number" || !Number.isInteger(raw)) {
        errors.push({
          field: field.name,
          code: "INVALID_TYPE",
          message: `${field.label} (${field.name}) must be an integer.`,
        });
        continue;
      }
      if (typeof field.minimum === "number" && raw < field.minimum) {
        errors.push({
          field: field.name,
          code: "MIN_VALUE",
          message: `${field.label} (${field.name}) must be at least ${field.minimum}.`,
        });
        continue;
      }
      if (typeof field.maximum === "number" && raw > field.maximum) {
        errors.push({
          field: field.name,
          code: "MAX_VALUE",
          message: `${field.label} (${field.name}) must be at most ${field.maximum}.`,
        });
        continue;
      }
      normalizedArgs[field.name] = raw;
      continue;
    }

    // String field
    if (typeof raw !== "string") {
      errors.push({
        field: field.name,
        code: "INVALID_TYPE",
        message: `${field.label} (${field.name}) must be a string.`,
      });
      continue;
    }

    const trimmed = raw.trim();

    if (field.required && trimmed.length === 0) {
      errors.push({
        field: field.name,
        code: "REQUIRED",
        message: `${field.label} (${field.name}) is required.`,
      });
      continue;
    }

    if (!field.required && trimmed.length === 0) {
      if (!Array.isArray(field.enum) && typeof field.default === "string" && field.default.length > 0) {
        normalizedArgs[field.name] = field.default;
      }
      continue;
    }

    if (typeof field.minLength === "number" && field.minLength > 0 && trimmed.length < field.minLength) {
      errors.push({
        field: field.name,
        code: "MIN_LENGTH",
        message: `${field.label} (${field.name}) must be at least ${field.minLength} characters.`,
      });
      continue;
    }

    if (typeof field.maxLength === "number" && trimmed.length > field.maxLength) {
      errors.push({
        field: field.name,
        code: "MAX_LENGTH",
        message: `${field.label} (${field.name}) must be at most ${field.maxLength} characters.`,
      });
      continue;
    }

    if (typeof field.pattern === "string" && field.pattern.length > 0 && trimmed.length > 0) {
      const regex = new RegExp(anchorPattern(field.pattern));
      if (!regex.test(trimmed)) {
        errors.push({
          field: field.name,
          code: "PATTERN",
          message: `${field.label} (${field.name}) must match ${field.pattern}.`,
        });
        continue;
      }
    }

    if (Array.isArray(field.enum) && !field.enum.includes(trimmed)) {
      errors.push({
        field: field.name,
        code: "INVALID_ENUM",
        message: `${field.label} (${field.name}) must be one of: ${field.enum.join(", ")}.`,
      });
      continue;
    }

    normalizedArgs[field.name] = trimmed;
  }

  // Evaluate declarative conditional rules (JSON Schema if/then)
  if (Array.isArray(action.conditionalRules)) {
    const fieldsWithErrors = new Set(errors.map((e) => e.field));
    for (const rule of action.conditionalRules) {
      if (normalizedArgs[rule.when.field] === rule.when.equals) {
        for (const reqFieldName of rule.requireFields) {
          if (fieldsWithErrors.has(reqFieldName)) continue;
          const val = normalizedArgs[reqFieldName];
          const missing = val === undefined || val === "";
          if (missing) {
            const meta = fieldByName.get(reqFieldName);
            errors.push({
              field: reqFieldName,
              code: "CONDITIONAL_REQUIRED",
              message: `${meta?.label ?? reqFieldName} (${reqFieldName}) is required when ${rule.when.field} is "${String(rule.when.equals)}".`,
            });
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    action: action.name,
    normalizedArgs,
    errors,
  };
}

/**
 * Deeply clone board state to guarantee reducer purity.
 * @param {import('./canonical-schema.d.ts').BoardState} state
 * @returns {import('./canonical-schema.d.ts').BoardState}
 */
function cloneState(state) {
  return {
    items: state.items.map((item) => ({ ...item })),
    nextSequence: state.nextSequence,
    archivedCount: state.archivedCount,
    archiveLog: state.archiveLog.map((entry) => ({ ...entry })),
    appliedCount: state.appliedCount,
    lastAction: state.lastAction ? { ...state.lastAction, args: { ...state.lastAction.args } } : null,
  };
}

/**
 * Pure deterministic reducer backing both Human DOM Form submissions and WebMCP JSON tool calls.
 * Throws if arguments fail `validateActionArgs` or if a target task ID does not exist.
 * @param {import('./canonical-schema.d.ts').BoardState} state
 * @param {string} actionName
 * @param {unknown} rawArgs
 * @returns {import('./canonical-schema.d.ts').BoardState}
 */
export function reduceState(state, actionName, rawArgs) {
  const validation = validateActionArgs(actionName, rawArgs);
  if (!validation.valid) {
    const err = new Error(validation.errors.map((e) => e.message).join(" "));
    err.name = "SchemaValidationError";
    /** @type {any} */ (err).validation = validation;
    throw err;
  }

  const args = validation.normalizedArgs;
  const next = cloneState(state);

  if (actionName === "add_item") {
    const id = `TASK-${String(next.nextSequence).padStart(3, "0")}`;
    next.nextSequence += 1;
    next.items.push({
      id,
      title: /** @type {string} */ (args.title),
      priority: /** @type {import('./canonical-schema.d.ts').PriorityLevel} */ (args.priority),
      status: "open",
      owner: /** @type {string} */ (args.owner),
      note: "",
    });
  } else if (actionName === "update_priority") {
    const targetId = /** @type {string} */ (args.id);
    const target = next.items.find((item) => item.id === targetId);
    if (!target) {
      const err = new Error(`Task "${targetId}" was not found in current state.`);
      err.name = "DomainExecutionError";
      throw err;
    }
    target.priority = /** @type {import('./canonical-schema.d.ts').PriorityLevel} */ (args.priority);
    if (typeof args.status === "string" && args.status.length > 0) {
      target.status = /** @type {import('./canonical-schema.d.ts').TaskStatus} */ (args.status);
    }
  } else if (actionName === "assign_owner") {
    const targetId = /** @type {string} */ (args.id);
    const target = next.items.find((item) => item.id === targetId);
    if (!target) {
      const err = new Error(`Task "${targetId}" was not found in current state.`);
      err.name = "DomainExecutionError";
      throw err;
    }
    target.owner = /** @type {string} */ (args.owner);
    if (typeof args.note === "string" && args.note.length > 0) {
      target.note = args.note;
    }
  } else if (actionName === "archive_completed") {
    const remaining = [];
    const archivedIds = [];
    for (const item of next.items) {
      if (item.status === "done") {
        archivedIds.push(item.id);
      } else {
        remaining.push(item);
      }
    }
    next.items = remaining;
    next.archivedCount += archivedIds.length;
    next.archiveLog.push({
      reason: typeof args.reason === "string" && args.reason.length > 0 ? args.reason : "sprint-cutoff",
      count: archivedIds.length,
      ids: archivedIds,
    });
  } else if (actionName === "escalate_incident") {
    const targetId = /** @type {string} */ (args.id);
    const target = next.items.find((item) => item.id === targetId);
    if (!target) {
      const err = new Error(`Task "${targetId}" was not found in current state.`);
      err.name = "DomainExecutionError";
      throw err;
    }
    const severity = /** @type {import('./canonical-schema.d.ts').PriorityLevel} */ (args.severity);
    target.priority = severity;
    const pager = typeof args.pager_channel === "string" ? ` pager=${args.pager_channel}` : "";
    const sla = typeof args.sla_minutes === "number" ? ` sla=${args.sla_minutes}m` : "";
    target.note = `[ESCALATED ${severity}${pager}${sla}] ${String(args.summary)}`;
  }

  next.appliedCount += 1;
  next.lastAction = {
    name: actionName,
    args: { ...args },
  };

  return next;
}

/**
 * Non-throwing execution wrapper that returns full validation, error, and FNV-1a hash telemetry.
 * @param {import('./canonical-schema.d.ts').BoardState} state
 * @param {string} actionName
 * @param {unknown} rawArgs
 * @returns {import('./canonical-schema.d.ts').ExecutionOutcome}
 */
export function executeAction(state, actionName, rawArgs) {
  const validation = validateActionArgs(actionName, rawArgs);
  if (!validation.valid) {
    return {
      ok: false,
      state,
      hash: hashState(state),
      validation,
      error: validation.errors.map((e) => e.message).join(" "),
    };
  }

  try {
    const nextState = reduceState(state, actionName, validation.normalizedArgs);
    return {
      ok: true,
      state: nextState,
      hash: hashState(nextState),
      validation,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      state,
      hash: hashState(state),
      validation,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Serialize any JSON value with deterministically sorted object keys.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(obj[key])).join(",") + "}";
}

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const textEncoder = new TextEncoder();

/**
 * Compute deterministic 64-bit FNV-1a hash over canonical JSON state.
 * Returns `fnv1a64:<16-hex-chars>` for crisp parity verification.
 * @param {import('./canonical-schema.d.ts').BoardState} state
 * @returns {string}
 */
export function hashState(state) {
  const serialized = canonicalJson(state);
  const bytes = textEncoder.encode(serialized);
  let hash = FNV_OFFSET_BASIS_64;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV_PRIME_64) & MASK_64;
  }
  return `fnv1a64:${hash.toString(16).padStart(16, "0")}`;
}
