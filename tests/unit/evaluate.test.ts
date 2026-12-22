import fc from "fast-check";
import { expect, it, vi } from "vitest";
import { evaluate } from "../../src/server/domain/evaluate";

vi.mock("server-only", () => ({}));

const golden = {
  goal: "lose", sex: "male", age: 25, heightCm: 175,
  weightKg: 80, targetWeightKg: 65, workoutsPerWeek: 3, preferences: {},
} as const;
const baseDate = "2026-01-01";

it("T01 evaluates the golden sample", () => {
  const result = evaluate(golden, baseDate);
  expect(result).toMatchObject({
    bmi: 26.12, ree: 1773.75, dailyKcal: 2395, deltaKg: -15, days: 210,
    baseDate, targetDate: "2026-07-30", algorithmVersion: "1.0.0",
  });
  expect(result.curve).toHaveLength(31);
  expect(result.curve[0]).toEqual({ date: baseDate, weightKg: 80 });
  expect(result.curve[1]).toEqual({ date: "2026-01-08", weightKg: 79.5 });
  expect(result.curve[30]).toEqual({ date: "2026-07-30", weightKg: 65 });
});

it.each([1929, 1929, 2170, 2170, 2412, 2412, 2653, 2653].map(
  (dailyKcal, workoutsPerWeek) => ({ dailyKcal, workoutsPerWeek }),
))("uses the female REE and the activity factor for $workoutsPerWeek workouts", ({
  dailyKcal, workoutsPerWeek,
}) => {
  expect(evaluate({ ...golden, sex: "female", workoutsPerWeek }, baseDate)).toMatchObject({
    ree: 1607.75, dailyKcal,
  });
});

it("rounds exact BMI, energy and interpolated weight midpoints up", () => {
  const result = evaluate({
    ...golden, goal: "gain", weightKg: 80.5, heightCm: 200, targetWeightKg: 81.4, workoutsPerWeek: 4,
  }, baseDate);
  expect(result).toMatchObject({ bmi: 20.13, ree: 1935, dailyKcal: 2903 });
  const loss = evaluate({ ...golden, targetWeightKg: 77.2 }, baseDate);
  expect(loss.curve.slice(-2)).toEqual([
    { date: "2026-02-05", weightKg: 77.6 },
    { date: "2026-02-10", weightKg: 77.2 },
  ]);
});

it.each([
  ["2027-12-28", "2028-01-04", "2028-01-06"],
  ["2028-02-26", "2028-03-04", "2028-03-06"],
])("adds UTC days across calendar boundaries from %s", (start, week, end) => {
  const result = evaluate({ ...golden, goal: "gain", targetWeightKg: 80.6 }, start);
  expect(result.curve).toEqual([
    { date: start, weightKg: 80 },
    { date: week, weightKg: 80.5 },
    { date: end, weightKg: 80.6 },
  ]);
  expect(result.targetDate).toBe(end);
});

it("keeps the base date and one point when maintaining", () => {
  expect(evaluate({ ...golden, goal: "maintain", targetWeightKg: 80 }, baseDate)).toMatchObject({
    days: 0, deltaKg: 0, targetDate: baseDate, curve: [{ date: baseDate, weightKg: 80 }],
  });
});

it("rejects malformed inputs and invalid dates", () => {
  for (const answers of [
    { ...golden, weightKg: 80.01 }, { ...golden, goal: "gain" },
    { ...golden, preferences: { extra: true } }, { ...golden, heightCm: NaN },
  ]) {
    expect(() => evaluate(answers, baseDate)).toThrow();
  }
  for (const date of ["2026-02-30", "2027-02-29", "2026-1-01", "2026-01-01T00:00:00Z"]) {
    expect(() => evaluate(golden, date)).toThrow();
  }
});

const goal = fc.constantFrom("lose", "gain", "maintain");
const weights = fc.integer({ min: 350, max: 2500 });
const legalWeights = goal.chain((direction) => weights.map((weight) => ({
  direction,
  weight: direction === "lose" ? Math.max(351, weight) : direction === "gain" ? Math.min(2499, weight) : weight,
})).chain(({ weight, direction }) => fc.record({
  goal: fc.constant(direction),
  weightKg: fc.constant(weight / 10),
  targetWeightKg: fc.integer({
    min: direction === "lose" ? Math.max(350, Math.ceil(weight * 7 / 10)) : weight + Number(direction === "gain"),
    max: direction === "gain" ? Math.min(2500, weight + Math.floor(weight * 3 / 10)) : weight - Number(direction === "lose"),
  }).map((target) => target / 10),
})));

it("T17 keeps legal evaluations finite, monotone and deterministic", () => {
  fc.assert(fc.property(
    legalWeights,
    fc.constantFrom("male", "female"),
    fc.integer({ min: 19, max: 78 }),
    fc.integer({ min: 130, max: 220 }),
    fc.integer({ min: 0, max: 7 }),
    fc.date({ min: new Date("1900-01-01"), max: new Date("2100-12-31"), noInvalidDate: true }),
    (weights, sex, age, heightCm, workoutsPerWeek, date) => {
      const answers = { ...weights, sex, age, heightCm, workoutsPerWeek, preferences: {} };
      const base = date.toISOString().slice(0, 10);
      const result = evaluate(answers, base);
      const { bmi, ree, deltaKg, dailyKcal, days, curve, targetDate } = result;
      expect([bmi, ree, deltaKg, dailyKcal, days, ...curve.map((point) => point.weightKg)]
        .every(Number.isFinite)).toBe(true);
      expect(curve[0]).toEqual({ date: base, weightKg: answers.weightKg });
      expect(curve.at(-1)).toEqual({ date: targetDate, weightKg: answers.targetWeightKg });
      if (answers.goal === "maintain") expect(curve).toHaveLength(1);
      for (let i = 1; i < curve.length; i++) {
        expect(curve[i].date > curve[i - 1].date).toBe(true);
        const change = curve[i].weightKg - curve[i - 1].weightKg;
        if (answers.goal === "lose") expect(change).toBeLessThanOrEqual(0);
        else expect(change).toBeGreaterThanOrEqual(0);
      }
      expect(evaluate(answers, base)).toEqual(result);
    },
  ));
});
