import { Cp2Error } from "../../cp2-error.js";
import type { TeacherContext } from "./teacher-context.js";

export const teacherFocuses = [
  "RECURRING_TASKS",
  "LEARNING_OPPORTUNITIES",
  "TRAINING_STRATEGY",
  "CANDIDATE_EXAMPLES",
  "TRAINING_REQUIREMENTS",
  "MODEL_WEAKNESSES",
  "MAINTENANCE"
] as const;
export type TeacherFocus = (typeof teacherFocuses)[number];
export interface TeacherRecommendation {
  taskKey: string | null;
  suggestion: string;
  rationale: string;
}

export function parseTeacherFocus(value: unknown): TeacherFocus {
  if (typeof value !== "string" || !teacherFocuses.some((focus) => focus === value))
    throw new Cp2Error(
      400,
      "SHOP_TEACHER_INVALID_FOCUS",
      "Choose a supported recommendation focus."
    );
  return value as TeacherFocus;
}

/** Strictly validate untrusted model output. It never authorizes an action or verifies an example. */
export function parseTeacherRecommendations(
  text: string,
  context: TeacherContext
): TeacherRecommendation[] {
  const invalid = (): never => {
    throw new Cp2Error(
      502,
      "SHOP_TEACHER_INVALID_OUTPUT",
      "The teacher returned an invalid recommendation."
    );
  };
  if (Buffer.byteLength(text, "utf8") > 12000) return invalid();
  let output: unknown;
  try {
    output = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (!output || typeof output !== "object" || Array.isArray(output)) return invalid();
  const envelope = output as Record<string, unknown>;
  if (
    Object.keys(envelope).length !== 1 ||
    !Array.isArray(envelope.recommendations) ||
    envelope.recommendations.length > 5
  )
    return invalid();
  const taskKeys = new Set(context.tasks.map((task) => task.taskKey));
  const recommendations: TeacherRecommendation[] = [];
  for (const value of envelope.recommendations) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
    const item = value as Record<string, unknown>;
    if (
      Object.keys(item).length !== 3 ||
      !(
        item.taskKey === null ||
        (typeof item.taskKey === "string" && taskKeys.has(item.taskKey))
      ) ||
      typeof item.suggestion !== "string" ||
      item.suggestion.trim().length === 0 ||
      item.suggestion.length > 600 ||
      typeof item.rationale !== "string" ||
      item.rationale.trim().length === 0 ||
      item.rationale.length > 600
    )
      return invalid();
    recommendations.push({
      taskKey: item.taskKey,
      suggestion: item.suggestion.trim(),
      rationale: item.rationale.trim()
    });
  }
  return recommendations;
}
