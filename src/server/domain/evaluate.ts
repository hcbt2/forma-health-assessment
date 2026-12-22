import "server-only";

import { answersSchema, validateTargetWeight } from "../../contracts/assessment";

export const ALGORITHM_VERSION = "1.0.0";

export type EvaluationResult = {
  bmi: number;
  ree: number;
  dailyKcal: number;
  deltaKg: number;
  days: number;
  baseDate: string;
  targetDate: string;
  curve: { date: string; weightKg: number }[];
  algorithmVersion: string;
};

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n) return -roundHalfUp(-numerator, denominator);
  return (numerator * 2n + denominator) / (denominator * 2n);
}

const activityPercent = [120n, 120n, 135n, 135n, 150n, 150n, 165n, 165n];

export function evaluate(input: unknown, baseDate: string): EvaluationResult {
  const answers = answersSchema.parse(input);
  const { goal, sex, age, heightCm, weightKg, targetWeightKg, workoutsPerWeek } = answers;
  if (validateTargetWeight(goal, weightKg, targetWeightKg)) {
    throw new RangeError("Invalid target weight");
  }

  const base = new Date(`${baseDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDate) || !Number.isFinite(base.getTime())
    || base.toISOString().slice(0, 10) !== baseDate) {
    throw new RangeError("Invalid UTC base date");
  }

  const weightTenths = BigInt(weightKg.toFixed(1).replace(".", ""));
  const targetTenths = BigInt(targetWeightKg.toFixed(1).replace(".", ""));
  const deltaTenths = targetTenths - weightTenths;
  const absDeltaTenths = deltaTenths < 0n ? -deltaTenths : deltaTenths;
  const height = BigInt(heightCm);
  const bmiHundredths = roundHalfUp(weightTenths * 100_000n, height * height);
  const reeHundredths = 100n * (weightTenths - 5n * BigInt(age) + (sex === "male" ? 5n : -161n))
    + 625n * height;
  const dailyKcal = roundHalfUp(reeHundredths * activityPercent[workoutsPerWeek], 10_000n);
  const days = (absDeltaTenths * 14n + 9n) / 10n;

  function dateAt(offset: bigint): string {
    const date = new Date(base);
    date.setUTCDate(date.getUTCDate() + Number(offset));
    const iso = date.toISOString();
    if (iso.length !== 24) throw new RangeError("Projected date exceeds four-digit calendar year");
    return iso.slice(0, 10);
  }

  const targetDate = dateAt(days);
  const curve: EvaluationResult["curve"] = [];
  for (let offset = 0n; offset < days; offset += 7n) {
    const pointTenths = roundHalfUp(weightTenths * days + deltaTenths * offset, days);
    curve.push({ date: dateAt(offset), weightKg: Number(pointTenths) / 10 });
  }
  curve.push({ date: targetDate, weightKg: Number(targetTenths) / 10 });

  return {
    bmi: Number(bmiHundredths) / 100,
    ree: Number(reeHundredths) / 100,
    dailyKcal: Number(dailyKcal),
    deltaKg: Number(deltaTenths) / 10,
    days: Number(days),
    baseDate,
    targetDate,
    curve,
    algorithmVersion: ALGORITHM_VERSION,
  };
}
