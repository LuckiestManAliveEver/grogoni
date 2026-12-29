import type { AiModelSummary, ModelExecutionTarget } from "@grogoni/shared-types";

import type { MerchantCopy } from "./merchant-copy";

/**
 * "Which brain should your helper use?" (mockup 6, docs/frontend/soko-mockup-review.md): the
 * models this deployment can actually run, in plain words. Nothing here is guessed: each line
 * comes from what the catalogue says about the model (its capabilities, where it runs, who pays).
 */
export interface BrainOption {
  id: string;
  name: string;
  /** What it is good at, from its capabilities. */
  line: string;
  /** Included with Grogoni, or paid by the shop. */
  cost: string;
  merchantPays: boolean;
  /** Needs internet, or runs on the shop's own computer. */
  where: string;
  executionTarget: ModelExecutionTarget;
  recommended: boolean;
}

const onPremisesTargets: ReadonlySet<ModelExecutionTarget> = new Set(["local"]);

export function brainOptions(
  models: readonly AiModelSummary[],
  copy: MerchantCopy["brain"]
): BrainOption[] {
  return models
    .filter(
      (model) =>
        model.available &&
        model.runtimeAvailability?.backend === "configured" &&
        model.hostedExecutionTarget !== undefined
    )
    .map((model) => {
      const target = model.hostedExecutionTarget!;
      const strengths = [
        model.capabilities.includes("reasoning") ? copy.thinks : null,
        model.capabilities.includes("vision") ? copy.photos : null,
        model.capabilities.includes("multilingual") ? copy.languages : null
      ].filter((value): value is string => value !== null);
      const merchantPays = model.costResponsibility === "merchant";
      return {
        id: model.id,
        name: model.label,
        line: strengths.length > 0 ? strengths.join(" · ") : copy.everyday,
        cost: merchantPays ? copy.youPay : copy.included,
        merchantPays,
        where: onPremisesTargets.has(target) ? copy.shopComputer : copy.needsInternet,
        executionTarget: target,
        recommended: model.recommended
      };
    })
    .sort((left, right) => Number(right.recommended) - Number(left.recommended));
}

/** How the server should run a choice: hosted targets cloud only, the shop's computer first. */
export function brainExecutionMode(target: ModelExecutionTarget): "CLOUD_ONLY" | "LOCAL_FIRST" {
  return onPremisesTargets.has(target) ? "LOCAL_FIRST" : "CLOUD_ONLY";
}
