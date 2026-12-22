import type { Answers } from "./assessment";

export const GOLDEN_ACCEPTANCE_SAMPLE = {
  input: { goal: "lose", sex: "male", age: 25, heightCm: 175, weightKg: 80, targetWeightKg: 65, workoutsPerWeek: 3 },
  baseDate: "2026-01-01",
  expected: {
    bmi: 26.12, ree: 1773.75, dailyKcal: 2395, deltaKg: -15, days: 210,
    targetDate: "2026-07-30", curveLength: 31,
    firstPoint: { date: "2026-01-01", weightKg: 80 },
    secondPoint: { date: "2026-01-08", weightKg: 79.5 },
    lastPoint: { date: "2026-07-30", weightKg: 65 },
  },
} as const satisfies { input: Omit<Answers, "preferences">; baseDate: string; expected: object };

export const SYNTHETIC_PREFERENCE_SAMPLES = {
  A: { setting: ["home"], barrier: ["time"] },
  B: { setting: ["gym"], barrier: ["time"] },
  C: {},
} as const satisfies Record<string, Answers["preferences"]>;
