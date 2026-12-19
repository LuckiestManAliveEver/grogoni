import { randomUUID } from "node:crypto";
import { Cp2Error } from "../../cp2-error.js";

/** A draft is descriptive only: it cannot be trained, routed or promoted. */
export interface ShopTaskDraft {
  id: string;
  businessId: string;
  taskKey: string;
  version: number;
  description: string;
  risk: "LOW" | "MEDIUM" | "HIGH";
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  status: "DRAFT";
  createdByUserId: string;
  createdAt: string;
}

function invalid(message: string): never {
  throw new Cp2Error(400, "SHOP_TASK_INVALID", message);
}

function schema(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid("A task schema must be a JSON object.");
  let encoded: string | undefined;
  try {
    encoded = JSON.stringify(value);
  } catch {
    return invalid("A task schema must be valid JSON.");
  }
  if (encoded === undefined || Buffer.byteLength(encoded, "utf8") > 16000)
    return invalid("A task schema must be at most 16000 bytes.");
  return JSON.parse(encoded) as Record<string, unknown>;
}

/** These checks permit saving a draft; they do not validate schemas for activation. */
export function createShopTaskDraft(input: {
  businessId: string;
  actorId: string;
  taskKey: unknown;
  version: unknown;
  description: unknown;
  risk: unknown;
  inputSchema: unknown;
  outputSchema: unknown;
  now: Date;
}): ShopTaskDraft {
  if (
    typeof input.taskKey !== "string" ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u.test(input.taskKey) ||
    input.taskKey.length > 120
  )
    return invalid("Use a namespaced task identifier.");
  if (
    typeof input.version !== "number" ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1 ||
    input.version > 1000000
  )
    return invalid("Task version must be a positive integer.");
  if (
    typeof input.description !== "string" ||
    input.description.trim().length < 1 ||
    input.description.length > 2000
  )
    return invalid("Task description is required and must be at most 2000 characters.");
  if (input.risk !== "LOW" && input.risk !== "MEDIUM" && input.risk !== "HIGH")
    return invalid("Task risk must be LOW, MEDIUM or HIGH.");
  return {
    id: randomUUID(),
    businessId: input.businessId,
    taskKey: input.taskKey,
    version: input.version,
    description: input.description.trim(),
    risk: input.risk,
    inputSchema: schema(input.inputSchema),
    outputSchema: schema(input.outputSchema),
    status: "DRAFT",
    createdByUserId: input.actorId,
    createdAt: input.now.toISOString()
  };
}

/** Reject malformed snapshot records; this is not task activation validation. */
export function isShopTaskDraft(value: unknown): value is ShopTaskDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (
    record.status !== "DRAFT" ||
    typeof record.id !== "string" ||
    record.id.trim().length === 0 ||
    typeof record.businessId !== "string" ||
    record.businessId.trim().length === 0 ||
    typeof record.createdByUserId !== "string" ||
    record.createdByUserId.trim().length === 0 ||
    typeof record.createdAt !== "string" ||
    !Number.isFinite(Date.parse(record.createdAt))
  )
    return false;
  try {
    createShopTaskDraft({
      businessId: record.businessId,
      actorId: record.createdByUserId,
      taskKey: record.taskKey,
      version: record.version,
      description: record.description,
      risk: record.risk,
      inputSchema: record.inputSchema,
      outputSchema: record.outputSchema,
      now: new Date(record.createdAt)
    });
    return true;
  } catch {
    return false;
  }
}
