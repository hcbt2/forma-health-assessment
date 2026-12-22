import "server-only";

import type { Assessment } from "@prisma/client";
import { progressSchema, readStoredPreferences, stepDefinitions, type Answers, type Progress } from "../../contracts/assessment";

type AssessmentProgress = Pick<Assessment, "status" | "version" | keyof Answers>;

export function projectProgress(assessment: AssessmentProgress): Progress {
  const { status, version } = assessment;
  const answers = Object.fromEntries(
    stepDefinitions.flatMap(({ field }) => {
      const value = assessment[field];
      if (value === null) return [];
      return [[field, field === "weightKg" || field === "targetWeightKg" ? Number(value) : field === "preferences" ? readStoredPreferences(value) : value]];
    }),
  );
  const nextStep = status === "SUBMITTED"
    ? null
    : stepDefinitions.find(({ field }) => !Object.hasOwn(answers, field))?.step ?? null;

  return progressSchema.parse({ status, version, answers, nextStep });
}
