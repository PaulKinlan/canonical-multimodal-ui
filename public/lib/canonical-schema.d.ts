export type ActionName =
  | "request_refund"
  | "exchange_size"
  | "report_delivery_issue";

export type OrderStatusTone = "delivered" | "refund" | "exchange" | "escalated";

export interface VisibilityCondition {
  readonly field: string;
  readonly equals: string | boolean | number;
}

export interface FieldDefinition {
  readonly name: string;
  readonly label: string;
  readonly type: "string" | "boolean" | "integer";
  readonly required: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly pattern?: string;
  readonly enum?: readonly string[];
  readonly enumLabels?: Readonly<Record<string, string>>;
  readonly default?: string | boolean | number;
  readonly placeholder?: string;
  readonly description: string;
  readonly visibleWhen?: VisibilityCondition;
}

export interface ConditionalRule {
  readonly when: VisibilityCondition;
  readonly requireFields: readonly string[];
  readonly description: string;
}

export interface ToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
}

export interface ActionDefinition {
  readonly name: ActionName;
  readonly label: string;
  readonly submitLabel: string;
  readonly description: string;
  readonly toolautosubmit: boolean;
  readonly annotations: ToolAnnotations;
  readonly exampleArgs: Readonly<Record<string, string | boolean | number>>;
  readonly fields: readonly FieldDefinition[];
  readonly conditionalRules?: readonly ConditionalRule[];
}

export type ActionDefinitionMap = Readonly<Record<string, ActionDefinition>>;

export interface DriftSpec {
  readonly action: ActionName;
  readonly summary: string;
  readonly renamedFields: Readonly<Record<string, string>>;
  readonly addedRequiredFields: readonly FieldDefinition[];
  readonly alwaysRequireExistingFields?: readonly string[];
}

export interface JsonSchemaProperty {
  type: "string" | "boolean" | "integer";
  description: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  enum?: string[];
  default?: string | boolean | number;
}

export interface JsonSchemaObject {
  $schema?: string;
  title?: string;
  description?: string;
  type: "object";
  additionalProperties: boolean;
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
  if?: Record<string, unknown>;
  then?: Record<string, unknown>;
  allOf?: Array<Record<string, unknown>>;
}

export interface WebMcpToolDefinition {
  name: ActionName;
  description: string;
  inputSchema: JsonSchemaObject;
  annotations: ToolAnnotations;
}

export interface OrderItem {
  sku: string;
  name: string;
  variant: string;
  size: string;
  priceGbp: number;
  qty: number;
  status: string;
  note: string;
}

export interface SupportRecord {
  ref: string;
  action: ActionName;
  summary: string;
  detail: string;
}

export interface OrderState {
  orderId: string;
  merchant: string;
  placedDate: string;
  deliveredLabel: string;
  carrier: string;
  shippingCity: string;
  currency: string;
  totalGbp: number;
  status: string;
  statusTone: OrderStatusTone;
  resolutionBanner: string;
  items: OrderItem[];
  records: SupportRecord[];
  nextRmaSeq: number;
  nextExchangeSeq: number;
  nextIncidentSeq: number;
  appliedCount: number;
  lastAction: {
    name: string;
    args: Record<string, string | boolean | number>;
  } | null;
}

export type ValidationCode =
  | "UNKNOWN_ACTION"
  | "INVALID_ARGS"
  | "REQUIRED"
  | "CONDITIONAL_REQUIRED"
  | "INVALID_TYPE"
  | "MIN_LENGTH"
  | "MAX_LENGTH"
  | "MIN_VALUE"
  | "MAX_VALUE"
  | "PATTERN"
  | "INVALID_ENUM"
  | "MUST_BE_TRUE"
  | "PARITY_DRIFT_ERROR"
  | "DOMAIN_ERROR";

export interface ValidationIssue {
  field: string;
  code: ValidationCode;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  action: string;
  normalizedArgs: Record<string, string | boolean | number>;
  errors: ValidationIssue[];
}

export interface ExecutionOutcome {
  ok: boolean;
  state: OrderState;
  hash: string;
  validation: ValidationResult;
  error: string | null;
}

export interface AgentPreset {
  readonly id: string;
  readonly prompt: string;
  readonly action: ActionName;
  readonly args: Readonly<Record<string, string | boolean | number>>;
}

export const ACTION_DEFINITIONS: ActionDefinitionMap;
export const ACTION_NAMES: readonly string[];
export const DRIFT_SPECS: Readonly<Record<string, DriftSpec>>;
export const AGENT_PRESETS: readonly AgentPreset[];

export function anchorPattern(pattern: string): string;
export function deriveJsonSchema(actionName?: string): Record<string, unknown>;
export function deriveWebMcpTools(): WebMcpToolDefinition[];
export function createInitialState(): OrderState;
export function coerceFormData(
  actionName: string,
  formData: FormData | Record<string, unknown>,
): Record<string, unknown>;
export function validateActionArgs(actionName: string, rawArgs: unknown): ValidationResult;
export function validateDriftedAgentCall(actionName: string, rawArgs: unknown): ValidationResult;
export function reduceState(state: OrderState, actionName: string, rawArgs: unknown): OrderState;
export function executeAction(
  state: OrderState,
  actionName: string,
  rawArgs: unknown,
): ExecutionOutcome;
export function canonicalJson(value: unknown): string;
export function hashState(state: OrderState): string;
