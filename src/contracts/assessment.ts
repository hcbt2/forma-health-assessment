import { z } from "zod";

const goal = z.enum(["lose", "maintain", "gain"]);
const sex = z.enum(["male", "female"]);
const weight = z.number().min(35).max(250).refine(
  (value) => value === Math.round(value * 10) / 10,
  "体重最多保留一位小数",
);
export const preferencesSchema = z.strictObject({
  setting: z.enum(["home", "outdoors", "gym"]).optional(),
  barrier: z.enum(["time", "consistency", "food"]).optional(),
});
export const stepDefinitions = [
  { step: 1, field: "goal", schema: goal },
  { step: 2, field: "sex", schema: sex },
  { step: 3, field: "age", schema: z.int().min(19).max(78) },
  { step: 4, field: "heightCm", schema: z.int().min(130).max(220) },
  { step: 5, field: "weightKg", schema: weight },
  { step: 6, field: "targetWeightKg", schema: weight },
  { step: 7, field: "workoutsPerWeek", schema: z.int().min(0).max(7) },
  { step: 8, field: "preferences", schema: preferencesSchema },
] as const;

export const answersSchema = z.strictObject({
  goal: stepDefinitions[0].schema,
  sex: stepDefinitions[1].schema,
  age: stepDefinitions[2].schema,
  heightCm: stepDefinitions[3].schema,
  weightKg: stepDefinitions[4].schema,
  targetWeightKg: stepDefinitions[5].schema,
  workoutsPerWeek: stepDefinitions[6].schema,
  preferences: stepDefinitions[7].schema,
});
export type Answers = z.infer<typeof answersSchema>;

const version = z.int().nonnegative();
const patchStep = <Step extends number, Value extends z.ZodType>(
  { step, schema }: { step: Step; schema: Value },
) => z.strictObject({ step: z.literal(step), value: schema, version });

export const patchAssessmentRequestSchema = z.discriminatedUnion("step", [
  patchStep(stepDefinitions[0]), patchStep(stepDefinitions[1]),
  patchStep(stepDefinitions[2]), patchStep(stepDefinitions[3]),
  patchStep(stepDefinitions[4]), patchStep(stepDefinitions[5]),
  patchStep(stepDefinitions[6]), patchStep(stepDefinitions[7]),
]);
export const createSessionRequestSchema = z.strictObject({});
export const submitAssessmentRequestSchema = z.strictObject({ version });
export const payRequestSchema = z.strictObject({});
export const postInsightsRequestSchema = z.strictObject({
  tier: z.enum(["brief", "detailed"]),
  consent: z.literal(true),
  noticeVersion: z.string(),
});

export function validateTargetWeight(
  goal: Answers["goal"], weightKg: number, targetWeightKg: number,
): "INVALID_TARGET" | null {
  if (!weight.safeParse(weightKg).success || !weight.safeParse(targetWeightKg).success) {
    return "INVALID_TARGET";
  }
  const weightTenths = Math.round(weightKg * 10);
  const delta = Math.round(targetWeightKg * 10) - weightTenths;
  const directionMatches = { lose: delta < 0, maintain: delta === 0, gain: delta > 0 };
  return directionMatches[goal] && Math.abs(delta) * 10 <= weightTenths * 3
    ? null
    : "INVALID_TARGET";
}

export const progressSchema = z.strictObject({
  status: z.enum(["DRAFT", "SUBMITTED"]),
  version,
  answers: answersSchema.partial(),
  nextStep: z.int().min(1).max(8).nullable(),
});
export type Progress = z.infer<typeof progressSchema>;
