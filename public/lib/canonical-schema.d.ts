export type ActionName =
  | "add_item"
  | "update_priority"
  | "assign_owner"
  | "archive_completed"
  | "escalate_incident";

export type PriorityLevel = "low" | "medium" | "high" | "critical";
export type TaskStatus = "open" | "in_progress" | "done";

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
  readonly default?: string | boolean | number;
  readonly placeholder?: string;
  readonly description: string;
}

export interface ConditionalRule {
  readonly when: {
    readonly field: string;
    readonly equals: string | boolean | number;
  };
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

export interface TaskItem {
  id: string;
  title: string;
  priority: PriorityLevel;
  status: TaskStatus;
  owner: string;
  note: string;
}

export interface ArchiveLogEntry {
  reason: string;
  count: number;
  ids: string[];
}

export interface BoardState {
  items: TaskItem[];
  nextSequence: number;
  archivedCount: number;
  archiveLog: ArchiveLogEntry[];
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
  | "MUST_BE_TRUE";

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
  state: BoardState;
  hash: string;
  validation: ValidationResult;
  error: string | null;
}

export const ACTION_DEFINITIONS: ActionDefinitionMap;
export const ACTION_NAMES: readonly string[];

export function anchorPattern(pattern: string): string;
export function deriveJsonSchema(actionName?: string): Record<string, unknown>;
export function deriveWebMcpTools(): WebMcpToolDefinition[];
export function createInitialState(): BoardState;
export function coerceFormData(
  actionName: string,
  formData: FormData | Record<string, unknown>,
): Record<string, unknown>;
export function validateActionArgs(actionName: string, rawArgs: unknown): ValidationResult;
export function reduceState(state: BoardState, actionName: string, rawArgs: unknown): BoardState;
export function executeAction(
  state: BoardState,
  actionName: string,
  rawArgs: unknown,
): ExecutionOutcome;
export function canonicalJson(value: unknown): string;
export function hashState(state: BoardState): string;
