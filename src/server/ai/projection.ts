import "server-only";

import type { Answers } from "../../contracts/assessment";
import type { InsightNotice } from "../../contracts/insights";

export type Tier = "brief" | "detailed";
export type InsightPayload = InsightNotice["payload"];
type Input = Pick<Answers, "goal" | "weightKg" | "targetWeightKg" | "workoutsPerWeek" | "preferences">;

export function projectInsightPayload(answers: Input, tier: Tier): InsightPayload {
  const weight = Math.round(answers.weightKg * 10);
  const delta = Math.abs(Math.round(answers.targetWeightKg * 10) - weight);
  const { setting, barrier } = answers.preferences;
  const bands = ["low", "medium", "high", "veryHigh"] as const;
  return {
    goal: answers.goal,
    activityBand: bands[Math.floor(answers.workoutsPerWeek / 2)],
    changeBand: delta === 0 ? "none" : delta * 10 <= weight ? "small" : "large",
    ...(tier === "detailed" && setting?.length ? { setting } : {}),
    ...(tier === "detailed" && barrier?.length ? { barrier } : {}),
  };
}
