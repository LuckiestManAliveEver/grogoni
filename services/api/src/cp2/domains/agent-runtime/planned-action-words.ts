import type { RuntimePlannedAction } from "@grogoni/shared-types";

/**
 * What a prepared change will do, as a person says it: "product.create" with a sugar draft is
 * "create product: Sugar, quantity 12". The reply is shown and, in a call, read aloud, so it
 * never holds a tool's internal name.
 */
export function plannedActionInWords(plan: Pick<RuntimePlannedAction, "toolName" | "input">) {
  const parts = plan.toolName.split(".");
  const verb = parts.pop()!;
  const label = [verb, ...parts].join(" ").replace(/[_-]+/gu, " ");
  const values: Record<string, unknown> = {
    ...plan.input,
    ...(isRecord(plan.input.product) ? plan.input.product : {})
  };
  const name = ["name", "productName", "customerName", "supplierName", "title"]
    .map((key) => values[key])
    .find((value): value is string => typeof value === "string" && value.trim() !== "");
  const details = [
    name?.trim().slice(0, 80),
    ...["quantity", "sellingPrice", "amount"].map((key) =>
      typeof values[key] === "number"
        ? `${key === "sellingPrice" ? "price" : key} ${values[key].toLocaleString("en-KE")}`
        : undefined
    )
  ].filter((detail) => detail !== undefined);
  return details.length === 0 ? label : `${label}: ${details.join(", ")}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
