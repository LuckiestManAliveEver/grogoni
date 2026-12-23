import type { ShopTaskDraft } from "./task-registry.js";

/** Draft metadata is untrusted; descriptions, examples and customer records are deliberately excluded. */
export interface TeacherContext {
  tasks: Array<{ taskKey: string; version: number; risk: "LOW" | "MEDIUM" | "HIGH" }>;
}

export function buildTeacherContext(
  businessId: string,
  drafts: readonly ShopTaskDraft[]
): TeacherContext {
  return {
    tasks: drafts
      .filter((task) => task.businessId === businessId && task.status === "DRAFT")
      .sort((a, b) => a.taskKey.localeCompare(b.taskKey) || a.version - b.version)
      .slice(0, 30)
      .map(({ taskKey, version, risk }) => ({ taskKey, version, risk }))
  };
}
