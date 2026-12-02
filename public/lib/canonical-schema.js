/**
 * Harbour Goods — Single-source declarative action schema, JSON Schema / WebMCP tool derivation,
 * parity drift simulator, deterministic order reducer, and FNV-1a canonical state hashing.
 *
 * Consumed directly by:
 * - Browser Order Portal & WebMCP registry (`public/app.js`)
 * - Cloudflare Edge Worker (`src/worker.ts`)
 * - Node unit tests (`tests/canonical-schema.test.mjs`)
 */

/** @type {import('./canonical-schema.d.ts').ActionDefinitionMap} */
export const ACTION_DEFINITIONS = Object.freeze({
  request_refund: Object.freeze({
    name: "request_refund",
    label: "Request Refund",
    submitLabel: "Submit Refund Request",
    description:
      "Request a refund for one or both items on Harbour Goods order #HG-4821. When reason is damaged, damageNote and receiptPhotoId (PHOTO-XXXX) become required.",
    toolautosubmit: false,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      orderId: "HG-4821",
      itemSku: "HG-JKT-M",
      reason: "damaged",
      damageNote: "Waterproof seam zip split along left pocket",
      receiptPhotoId: "PHOTO-4821",
      refundMethod: "original_payment",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "orderId",
        label: "Order Number",
        type: "string",
        required: true,
        minLength: 6,
        maxLength: 16,
        pattern: "^HG-\\d{4,}$",
        default: "HG-4821",
        placeholder: "HG-4821",
        description: "Harbour Goods order identifier matching HG-NNNN (e.g. HG-4821).",
      }),
      Object.freeze({
        name: "itemSku",
        label: "Item to Return",
        type: "string",
        required: true,
        enum: Object.freeze(["HG-JKT-M", "HG-BNI-M", "ALL"]),
        enumLabels: Object.freeze({
          "HG-JKT-M": "Coastal Waterproof Jacket — Size M (£145)",
          "HG-BNI-M": "Merino Watch Beanie — Size M (£38)",
          ALL: "Full Order — Both Items (£183)",
        }),
        default: "HG-JKT-M",
        description: "SKU of the item to refund: HG-JKT-M (Jacket £145), HG-BNI-M (Beanie £38), or ALL (£183).",
      }),
      Object.freeze({
        name: "reason",
        label: "Return Reason",
        type: "string",
        required: true,
        enum: Object.freeze(["damaged", "wrong_size", "not_as_described", "changed_mind"]),
        enumLabels: Object.freeze({
          damaged: "Arrived damaged / faulty",
          wrong_size: "Wrong size / fit",
          not_as_described: "Not as described",
          changed_mind: "Changed mind",
        }),
        default: "damaged",
        description:
          "Primary return reason. Choosing damaged conditionally requires damageNote and receiptPhotoId.",
      }),
      Object.freeze({
        name: "damageNote",
        label: "Damage Details",
        type: "string",
        required: false,
        minLength: 6,
        maxLength: 180,
        default: "Waterproof seam zip split along left pocket",
        placeholder: "Describe the fault or transit damage",
        description:
          "Short description of the fault (6–180 chars). Shown and required when reason is damaged.",
        visibleWhen: Object.freeze({ field: "reason", equals: "damaged" }),
      }),
      Object.freeze({
        name: "receiptPhotoId",
        label: "Damage Photo Reference",
        type: "string",
        required: false,
        minLength: 6,
        maxLength: 24,
        pattern: "^PHOTO-[A-Z0-9]{4,}$",
        default: "PHOTO-4821",
        placeholder: "PHOTO-4821",
        description:
          "Uploaded damage snapshot ID matching PHOTO-XXXX. Shown and required when reason is damaged.",
        visibleWhen: Object.freeze({ field: "reason", equals: "damaged" }),
      }),
      Object.freeze({
        name: "refundMethod",
        label: "Refund Method",
        type: "string",
        required: true,
        enum: Object.freeze(["original_payment", "store_credit"]),
        enumLabels: Object.freeze({
          original_payment: "Original payment card (3–5 working days)",
          store_credit: "Instant Harbour Goods store credit",
        }),
        default: "original_payment",
        description: "Destination for the approved refund: original_payment or store_credit.",
      }),
    ]),
    conditionalRules: Object.freeze([
      Object.freeze({
        when: Object.freeze({ field: "reason", equals: "damaged" }),
        requireFields: Object.freeze(["damageNote", "receiptPhotoId"]),
        description:
          "When reason === 'damaged', both damageNote and receiptPhotoId (PHOTO-XXXX) are required.",
      }),
    ]),
  }),

  exchange_size: Object.freeze({
    name: "exchange_size",
    label: "Exchange Size",
    submitLabel: "Queue Free Size Exchange",
    description:
      "Queue a free size exchange for a delivered Harbour Goods item and reserve replacement stock.",
    toolautosubmit: true,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      orderId: "HG-4821",
      itemSku: "HG-BNI-M",
      newSize: "L",
      shippingSpeed: "standard_free",
      fitNote: "Medium fits snug; swapping to Large",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "orderId",
        label: "Order Number",
        type: "string",
        required: true,
        minLength: 6,
        maxLength: 16,
        pattern: "^HG-\\d{4,}$",
        default: "HG-4821",
        placeholder: "HG-4821",
        description: "Harbour Goods order identifier matching HG-NNNN (e.g. HG-4821).",
      }),
      Object.freeze({
        name: "itemSku",
        label: "Item to Exchange",
        type: "string",
        required: true,
        enum: Object.freeze(["HG-BNI-M", "HG-JKT-M"]),
        enumLabels: Object.freeze({
          "HG-BNI-M": "Merino Watch Beanie — Current: Size M (£38)",
          "HG-JKT-M": "Coastal Waterproof Jacket — Current: Size M (£145)",
        }),
        default: "HG-BNI-M",
        description: "SKU of the delivered item to swap size: HG-BNI-M (Beanie) or HG-JKT-M (Jacket).",
      }),
      Object.freeze({
        name: "newSize",
        label: "Replacement Size",
        type: "string",
        required: true,
        enum: Object.freeze(["XS", "S", "M", "L", "XL"]),
        enumLabels: Object.freeze({
          XS: "Extra Small (XS)",
          S: "Small (S)",
          M: "Medium (M)",
          L: "Large (L)",
          XL: "Extra Large (XL)",
        }),
        default: "L",
        description: "Target replacement size: XS, S, M, L, or XL.",
      }),
      Object.freeze({
        name: "shippingSpeed",
        label: "Dispatch Speed",
        type: "string",
        required: true,
        enum: Object.freeze(["standard_free", "express_next_day"]),
        enumLabels: Object.freeze({
          standard_free: "Standard Tracked (Free)",
          express_next_day: "Express Next-Day Dispatch",
        }),
        default: "standard_free",
        description: "Outbound shipping tier for the replacement size.",
      }),
      Object.freeze({
        name: "fitNote",
        label: "Fit or Delivery Note",
        type: "string",
        required: false,
        minLength: 0,
        maxLength: 140,
        default: "Medium fits snug; swapping to Large",
        placeholder: "Optional sizing or courier note",
        description: "Optional customer note attached to the warehouse exchange slip.",
      }),
    ]),
  }),

  report_delivery_issue: Object.freeze({
    name: "report_delivery_issue",
    label: "Report Damaged / Missing Parcel",
    submitLabel: "Open Support Escalation",
    description:
      "Report a missing parcel or transit damage on order #HG-4821 and open escalation #INC-402. Conditionally requires carrierRef for missing parcels and integer slaHours (1..24) when priority is urgent.",
    toolautosubmit: false,
    annotations: Object.freeze({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    }),
    exampleArgs: Object.freeze({
      orderId: "HG-4821",
      issueType: "missing_parcel",
      carrierRef: "RM-884210",
      priority: "urgent",
      slaHours: 4,
      summary: "Parcel marked delivered at porch but never arrived at address",
    }),
    fields: Object.freeze([
      Object.freeze({
        name: "orderId",
        label: "Order Number",
        type: "string",
        required: true,
        minLength: 6,
        maxLength: 16,
        pattern: "^HG-\\d{4,}$",
        default: "HG-4821",
        placeholder: "HG-4821",
        description: "Harbour Goods order identifier matching HG-NNNN (e.g. HG-4821).",
      }),
      Object.freeze({
        name: "issueType",
        label: "Delivery Issue",
        type: "string",
        required: true,
        enum: Object.freeze(["missing_parcel", "damaged_parcel", "wrong_item"]),
        enumLabels: Object.freeze({
          missing_parcel: "Missing parcel (marked delivered)",
          damaged_parcel: "Outer parcel crushed / wet in transit",
          wrong_item: "Wrong item inside parcel",
        }),
        default: "missing_parcel",
        description:
          "Category of courier issue. Selecting missing_parcel conditionally requires carrierRef.",
      }),
      Object.freeze({
        name: "carrierRef",
        label: "Carrier Tracking Reference",
        type: "string",
        required: false,
        minLength: 6,
        maxLength: 20,
        pattern: "^RM-\\d{6,}$",
        default: "RM-884210",
        placeholder: "RM-884210",
        description:
          "Royal Mail tracking number matching RM-NNNNNN. Shown and required when issueType is missing_parcel.",
        visibleWhen: Object.freeze({ field: "issueType", equals: "missing_parcel" }),
      }),
      Object.freeze({
        name: "priority",
        label: "Escalation Priority",
        type: "string",
        required: true,
        enum: Object.freeze(["standard", "urgent"]),
        enumLabels: Object.freeze({
          standard: "Standard review (24h)",
          urgent: "Urgent escalation (requires SLA hours)",
        }),
        default: "urgent",
        description:
          "Support queue priority. Selecting urgent conditionally requires integer slaHours (1..24).",
      }),
      Object.freeze({
        name: "slaHours",
        label: "Response SLA (Hours, 1–24)",
        type: "integer",
        required: false,
        minimum: 1,
        maximum: 24,
        default: 4,
        placeholder: "4",
        description:
          "Integer response SLA between 1 and 24 hours. Shown and required when priority is urgent.",
        visibleWhen: Object.freeze({ field: "priority", equals: "urgent" }),
      }),
      Object.freeze({
        name: "summary",
        label: "Incident Summary",
        type: "string",
        required: true,
        minLength: 8,
        maxLength: 180,
        default: "Parcel marked delivered at porch but never arrived at address",
        placeholder: "Describe what happened at delivery",
        description: "Summary recorded on the courier escalation ticket (8–180 characters).",
      }),
    ]),
    conditionalRules: Object.freeze([
      Object.freeze({
        when: Object.freeze({ field: "issueType", equals: "missing_parcel" }),
        requireFields: Object.freeze(["carrierRef"]),
        description: "When issueType === 'missing_parcel', carrierRef (RM-NNNNNN) is required.",
      }),
      Object.freeze({
        when: Object.freeze({ field: "priority", equals: "urgent" }),
        requireFields: Object.freeze(["slaHours"]),
        description: "When priority === 'urgent', integer slaHours (1..24) is required.",
      }),
    ]),
  }),
});

export const ACTION_NAMES = Object.freeze(Object.keys(ACTION_DEFINITIONS));

/**
 * Simulated UI-only v2 contract drift used when "Simulate Parity Drift (Break Sync)" is active.
 * Models a realistic production bug: frontend/backend renamed fields or added required photo IDs
 * while the decoupled WebMCP tool schema still sends the previous field names.
 * @type {Readonly<Record<string, import('./canonical-schema.d.ts').DriftSpec>>}
 */
export const DRIFT_SPECS = Object.freeze({
  request_refund: Object.freeze({
    action: "request_refund",
    summary:
      'UI renamed "reason" -> "returnReason" and made "receiptPhotoId" unconditionally required, while the decoupled WebMCP tool still sends "reason".',
    renamedFields: Object.freeze({
      reason: "returnReason",
    }),
    alwaysRequireExistingFields: Object.freeze(["receiptPhotoId"]),
    addedRequiredFields: Object.freeze([]),
  }),
  exchange_size: Object.freeze({
    action: "exchange_size",
    summary:
      'UI renamed "newSize" -> "targetSize" and added required "warehouseZone", while the decoupled WebMCP tool still sends "newSize".',
    renamedFields: Object.freeze({
      newSize: "targetSize",
    }),
    addedRequiredFields: Object.freeze([
      Object.freeze({
        name: "warehouseZone",
        label: "Fulfillment Hub (UI-only v2 field)",
        type: "string",
        required: true,
        enum: Object.freeze(["UK-WEST", "UK-NORTH"]),
        default: "UK-WEST",
        description: "Drifted UI-only field added without updating the WebMCP tool schema.",
      }),
    ]),
  }),
  report_delivery_issue: Object.freeze({
    action: "report_delivery_issue",
    summary:
      'UI renamed "carrierRef" -> "carrierClaimId" and added required "receiptPhotoId", while the decoupled WebMCP tool still sends "carrierRef".',
    renamedFields: Object.freeze({
      carrierRef: "carrierClaimId",
    }),
    addedRequiredFields: Object.freeze([
      Object.freeze({
        name: "receiptPhotoId",
        label: "Porch / Doorstep Photo ID (UI-only v2 field)",
        type: "string",
        required: true,
        pattern: "^PHOTO-[A-Z0-9]{4,}$",
        default: "PHOTO-4821",
        placeholder: "PHOTO-4821",
        description: "Drifted UI-only field added without updating the WebMCP tool schema.",
      }),
    ]),
  }),
});

/**
 * Three realistic customer support prompts driven through the registered WebMCP tools.
 * @type {readonly import('./canonical-schema.d.ts').AgentPreset[]}
 */
export const AGENT_PRESETS = Object.freeze([
  Object.freeze({
    id: "refund-damaged-jacket",
    prompt: "Return the damaged jacket and request a refund",
    action: "request_refund",
    args: Object.freeze({
      orderId: "HG-4821",
      itemSku: "HG-JKT-M",
      reason: "damaged",
      damageNote: "Waterproof seam zip split along left pocket",
      receiptPhotoId: "PHOTO-4821",
      refundMethod: "original_payment",
    }),
  }),
  Object.freeze({
    id: "swap-beanie-large",
    prompt: "Swap my beanie to size Large",
    action: "exchange_size",
    args: Object.freeze({
      orderId: "HG-4821",
      itemSku: "HG-BNI-M",
      newSize: "L",
      shippingSpeed: "standard_free",
      fitNote: "Medium fits snug; swapping to Large",
    }),
  }),
  Object.freeze({
    id: "escalate-missing-parcel",
    prompt: "Escalate missing parcel #HG-4821",
    action: "report_delivery_issue",
    args: Object.freeze({
      orderId: "HG-4821",
      issueType: "missing_parcel",
      carrierRef: "RM-884210",
      priority: "urgent",
      slaHours: 4,
      summary: "Parcel marked delivered at porch but never arrived at address",
    }),
  }),
]);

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
    title: "HarbourGoodsCanonicalActionEnvelope",
    description: "Single-source Harbour Goods order portal schema derived from ACTION_DEFINITIONS.",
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
 * Create a fresh, deterministic initial Harbour Goods order state for Order #HG-4821.
 * @returns {import('./canonical-schema.d.ts').OrderState}
 */
export function createInitialState() {
  return {
    orderId: "HG-4821",
    merchant: "Harbour Goods",
    placedDate: "2026-11-26",
    deliveredLabel: "Delivered 3 days ago",
    carrier: "Royal Mail Tracked 24",
    shippingCity: "Bristol, UK",
    currency: "GBP",
    totalGbp: 183,
    status: "Delivered",
    statusTone: "delivered",
    resolutionBanner:
      "Delivered 3 days ago via Royal Mail Tracked 24. Eligible for 30-day self-service refunds, free size exchanges, and carrier escalations.",
    items: [
      {
        sku: "HG-JKT-M",
        name: "Coastal Waterproof Jacket",
        variant: "Slate Navy · Size M",
        size: "M",
        priceGbp: 145,
        qty: 1,
        status: "Delivered",
        note: "",
      },
      {
        sku: "HG-BNI-M",
        name: "Merino Watch Beanie",
        variant: "Oatmeal Rib · Size M",
        size: "M",
        priceGbp: 38,
        qty: 1,
        status: "Delivered",
        note: "",
      },
    ],
    records: [],
    nextRmaSeq: 8410,
    nextExchangeSeq: 3192,
    nextIncidentSeq: 402,
    appliedCount: 0,
    lastAction: null,
  };
}

/**
 * Coerce a browser/Node FormData object (or entry record) into typed arguments matching ACTION_DEFINITIONS.
 * Hidden conditional fields (when `visibleWhen` is not satisfied) are omitted just like an agent JSON call.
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
  const rawMap = {};
  for (const field of action.fields) {
    rawMap[field.name] = isFormData ? formData.get(field.name) : formData[field.name];
  }

  /** @type {Record<string, unknown>} */
  const args = {};

  for (const field of action.fields) {
    // Skip conditional fields whose visibility guard is false so hidden inputs do not leak stale defaults
    if (field.visibleWhen) {
      const controllerRaw = rawMap[field.visibleWhen.field];
      const controllerVal =
        typeof controllerRaw === "string" ? controllerRaw.trim() : controllerRaw;
      if (controllerVal !== field.visibleWhen.equals) {
        continue;
      }
    }

    const raw = rawMap[field.name];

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
 * Validate a decoupled WebMCP agent payload against the drifted UI v2 contract when
 * "Simulate Parity Drift (Break Sync)" is active, producing structured 400 PARITY_DRIFT_ERROR diagnostics.
 * @param {string} actionName
 * @param {unknown} rawArgs
 * @returns {import('./canonical-schema.d.ts').ValidationResult}
 */
export function validateDriftedAgentCall(actionName, rawArgs) {
  const drift = DRIFT_SPECS[actionName];
  if (!drift) {
    return validateActionArgs(actionName, rawArgs);
  }
  if (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    return {
      valid: false,
      action: actionName,
      normalizedArgs: {},
      errors: [
        {
          field: "_args",
          code: "PARITY_DRIFT_ERROR",
          message: "Drifted UI v2 endpoint expects a JSON object matching renamed UI form fields.",
        },
      ],
    };
  }

  const input = /** @type {Record<string, unknown>} */ (rawArgs);
  /** @type {import('./canonical-schema.d.ts').ValidationIssue[]} */
  const errors = [];

  for (const [oldName, newName] of Object.entries(drift.renamedFields)) {
    if (oldName in input) {
      errors.push({
        field: oldName,
        code: "PARITY_DRIFT_ERROR",
        message: `400 PARITY_DRIFT_ERROR: UI form renamed "${oldName}" to "${newName}", but decoupled WebMCP tool still sent "${oldName}".`,
      });
    }
    if (!(newName in input) || String(input[newName] ?? "").trim() === "") {
      errors.push({
        field: newName,
        code: "PARITY_DRIFT_ERROR",
        message: `400 PARITY_DRIFT_ERROR: Required UI v2 field "${newName}" missing from stale WebMCP payload.`,
      });
    }
  }

  for (const reqField of drift.alwaysRequireExistingFields ?? []) {
    if (!(reqField in input) || String(input[reqField] ?? "").trim() === "") {
      errors.push({
        field: reqField,
        code: "PARITY_DRIFT_ERROR",
        message: `400 PARITY_DRIFT_ERROR: UI v2 requires "${reqField}" unconditionally, omitted by stale WebMCP tool.`,
      });
    }
  }

  for (const added of drift.addedRequiredFields) {
    if (!(added.name in input) || String(input[added.name] ?? "").trim() === "") {
      errors.push({
        field: added.name,
        code: "PARITY_DRIFT_ERROR",
        message: `400 PARITY_DRIFT_ERROR: UI v2 added required field "${added.name}", absent from decoupled WebMCP schema.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    action: actionName,
    normalizedArgs: {},
    errors,
  };
}

/**
 * Deeply clone order state to guarantee reducer purity.
 * @param {import('./canonical-schema.d.ts').OrderState} state
 * @returns {import('./canonical-schema.d.ts').OrderState}
 */
function cloneState(state) {
  return {
    ...state,
    items: state.items.map((item) => ({ ...item })),
    records: state.records.map((rec) => ({ ...rec })),
    lastAction: state.lastAction ? { ...state.lastAction, args: { ...state.lastAction.args } } : null,
  };
}

/**
 * Pure deterministic reducer backing both Human DOM Form submissions and WebMCP JSON tool calls.
 * @param {import('./canonical-schema.d.ts').OrderState} state
 * @param {string} actionName
 * @param {unknown} rawArgs
 * @returns {import('./canonical-schema.d.ts').OrderState}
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
  const orderId = String(args.orderId ?? "");

  if (orderId !== next.orderId) {
    const err = new Error(`Order "${orderId}" was not found. Active order is ${next.orderId}.`);
    err.name = "DomainExecutionError";
    throw err;
  }

  if (actionName === "request_refund") {
    const sku = String(args.itemSku);
    const reason = String(args.reason);
    const refundMethod = String(args.refundMethod);
    const matchedItems = sku === "ALL" ? next.items : next.items.filter((i) => i.sku === sku);
    if (matchedItems.length === 0) {
      const err = new Error(`Item SKU "${sku}" was not found on order ${next.orderId}.`);
      err.name = "DomainExecutionError";
      throw err;
    }

    const rmaRef = `RMA-${next.nextRmaSeq}`;
    next.nextRmaSeq += 1;
    const refundTotal = matchedItems.reduce((sum, i) => sum + i.priceGbp * i.qty, 0);
    const methodLabel =
      refundMethod === "store_credit" ? "instant store credit" : "original payment card";
    const damageSuffix =
      typeof args.damageNote === "string"
        ? ` · ${args.damageNote}${typeof args.receiptPhotoId === "string" ? ` (${args.receiptPhotoId})` : ""}`
        : "";

    for (const item of matchedItems) {
      item.status = "Return Approved";
      item.note = `${rmaRef} (${reason}${damageSuffix})`;
    }

    next.status = "Return Approved";
    next.statusTone = "refund";
    next.resolutionBanner = `Return Approved (${rmaRef}) · £${refundTotal}.00 refund queued to ${methodLabel} for ${matchedItems.map((i) => i.name).join(" + ")}.`;
    next.records.unshift({
      ref: rmaRef,
      action: "request_refund",
      summary: `Return Approved · £${refundTotal}.00 (${methodLabel})`,
      detail: `${matchedItems.map((i) => i.name).join(", ")} · reason=${reason}${damageSuffix}`,
    });
  } else if (actionName === "exchange_size") {
    const sku = String(args.itemSku);
    const newSize = String(args.newSize);
    const shippingSpeed = String(args.shippingSpeed);
    const target = next.items.find((i) => i.sku === sku);
    if (!target) {
      const err = new Error(`Item SKU "${sku}" was not found on order ${next.orderId}.`);
      err.name = "DomainExecutionError";
      throw err;
    }

    const prevSize = target.size;
    const excRef = `EXC-${next.nextExchangeSeq}`;
    next.nextExchangeSeq += 1;
    const speedLabel =
      shippingSpeed === "express_next_day" ? "Express Next-Day Dispatch" : "Standard Tracked (Free)";

    target.size = newSize;
    target.variant = target.variant.replace(/Size [A-Z]+/, `Size ${newSize}`);
    target.status = "Exchange Queued";
    target.note = `${excRef} (${prevSize} -> ${newSize}${typeof args.fitNote === "string" ? ` · ${args.fitNote}` : ""})`;

    next.status = "Exchange Queued";
    next.statusTone = "exchange";
    next.resolutionBanner = `Exchange Queued (${excRef}) · ${target.name} swapped Size ${prevSize} -> ${newSize} · ${speedLabel}.`;
    next.records.unshift({
      ref: excRef,
      action: "exchange_size",
      summary: `Exchange Queued · ${target.name} (Size ${prevSize} -> ${newSize})`,
      detail: `${speedLabel}${typeof args.fitNote === "string" ? ` · ${args.fitNote}` : ""}`,
    });
  } else if (actionName === "report_delivery_issue") {
    const issueType = String(args.issueType);
    const priority = String(args.priority);
    const incRef = `INC-${next.nextIncidentSeq}`;
    next.nextIncidentSeq += 1;
    const carrierPart = typeof args.carrierRef === "string" ? ` · carrier ${args.carrierRef}` : "";
    const slaPart = typeof args.slaHours === "number" ? ` · ${args.slaHours}h SLA` : "";

    for (const item of next.items) {
      if (item.status === "Delivered") {
        item.status = "Under Investigation";
      }
    }

    next.status = `Escalated #${incRef}`;
    next.statusTone = "escalated";
    next.resolutionBanner = `Escalated #${incRef} · ${issueType.replace(/_/g, " ")} (${priority}${carrierPart}${slaPart}) — ${String(args.summary)}`;
    next.records.unshift({
      ref: `#${incRef}`,
      action: "report_delivery_issue",
      summary: `Escalated #${incRef} · ${priority.toUpperCase()}${slaPart}`,
      detail: `${issueType}${carrierPart} · ${String(args.summary)}`,
    });
  }

  next.appliedCount += 1;
  next.lastAction = {
    name: actionName,
    args: { ...args },
  };

  return next;
}

/**
 * Non-throwing execution wrapper returning validation, error, and deterministic FNV-1a hash telemetry.
 * @param {import('./canonical-schema.d.ts').OrderState} state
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
 * Returns `fnv1a64:<16-hex-chars>` for byte-identical parity verification.
 * @param {import('./canonical-schema.d.ts').OrderState} state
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
