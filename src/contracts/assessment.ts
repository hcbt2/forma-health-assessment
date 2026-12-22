import { z } from "zod";

const goal = z.enum(["lose", "maintain", "gain"]);
const sex = z.enum(["male", "female"]);
const weight = z.number().min(35).max(250).refine(
  (value) => value === Math.round(value * 10) / 10,
  "体重最多保留一位小数",
);
const setting = z.enum(["home", "outdoors", "gym"]);
const barrier = z.enum(["time", "consistency", "food"]);
const choices = <T extends string>(schema: z.ZodType<T>, order: readonly T[]) =>
  z.array(schema).max(3).refine(items => new Set(items).size === items.length)
    .transform(items => order.filter(item => items.includes(item)));

export const preferencesSchema = z.strictObject({
  setting: choices(setting, setting.options).optional(),
  barrier: choices(barrier, barrier.options).optional(),
});

export function normalizePreferences(value: z.output<typeof preferencesSchema>) {
  return { ...(value.setting?.length ? { setting: setting.options.filter(item => value.setting?.includes(item)) } : {}),
    ...(value.barrier?.length ? { barrier: barrier.options.filter(item => value.barrier?.includes(item)) } : {}) };
}

export function readStoredPreferences(value: unknown) {
  const parsed = z.strictObject({
    setting: z.union([setting, z.array(setting)]).optional(),
    barrier: z.union([barrier, z.array(barrier)]).optional(),
  }).parse(value ?? {});
  return normalizePreferences(preferencesSchema.parse({
    setting: typeof parsed.setting === "string" ? [parsed.setting] : parsed.setting,
    barrier: typeof parsed.barrier === "string" ? [parsed.barrier] : parsed.barrier,
  }));
}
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
export const submitAssessmentRequestSchema = z.strictObject({
  version,
  briefConsent: z.strictObject({ consent: z.literal(true), noticeVersion: z.string() }).optional(),
});
export const payRequestSchema = z.strictObject({});
export const postInsightsRequestSchema = z.strictObject({
  tier: z.enum(["brief", "detailed"]),
  briefGrant: z.base64url().length(43).optional(),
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
