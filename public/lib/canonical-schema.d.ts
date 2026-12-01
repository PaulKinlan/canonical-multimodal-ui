export type ActionName =
  | "add_item"
  | "update_priority"
  | "assign_owner"
  | "archive_completed";

export type PriorityLevel = "low" | "medium" | "high" | "critical";
export type TaskStatus = "open" | "in_progress" | "done";

export interface FieldDefinition {
  readonly name: string;
  readonly label: string;
  readonly type: "string" | "boolean";
  readonly required: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly enum?: readonly string[];
  readonly default?: string | boolean;
  readonly placeholder?: string;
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
  readonly exampleArgs: Readonly<Record<string, string | boolean>>;
  readonly fields: readonly FieldDefinition[];
}

export type ActionDefinitionMap = Readonly<Record<string, ActionDefinition>>;

export interface JsonSchemaProperty {
  type: "string" | "boolean";
  description: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  enum?: string[];
  default?: string | boolean;
}

export interface JsonSchemaObject {
  $schema?: string;
  title?: string;
  description?: string;
  type: "object";
  additionalProperties: boolean;
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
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
    args: Record<string, string | boolean>;
  } | null;
}

export type ValidationCode =
  | "UNKNOWN_ACTION"
  | "INVALID_ARGS"
  | "REQUIRED"
  | "INVALID_TYPE"
  | "MIN_LENGTH"
  | "MAX_LENGTH"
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
  normalizedArgs: Record<string, string | boolean>;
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
