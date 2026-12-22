import "server-only";

import type { Assessment, Prisma } from "@prisma/client";
import type { z } from "zod";
import {
  answersSchema, normalizePreferences, readStoredPreferences, stepDefinitions, validateTargetWeight,
  type patchAssessmentRequestSchema, type Progress, type submitAssessmentRequestSchema,
} from "../../contracts/assessment";
import { randomBytes, createHash } from "node:crypto";
import { getBriefNotice, briefGrantBinding } from "./insights";
import { prisma } from "../db/client";
import { evaluate } from "../domain/evaluate";
import { projectProgress } from "../domain/progress";
import { AppError } from "../http";

export async function getAssessmentProgress(userId: string) {
  const assessment = await prisma.assessment.findUniqueOrThrow({ where: { userId } });
  return projectProgress(assessment);
}

type SaveStep = z.output<typeof patchAssessmentRequestSchema>;

function isReplay(progress: Progress, input: SaveStep): boolean {
  if (progress.status === "SUBMITTED") throw new AppError("ALREADY_SUBMITTED");
  if (input.version > progress.version) return false;
  if (input.step === 8) {
    const saved = progress.answers.preferences;
    return saved !== undefined && JSON.stringify(saved) === JSON.stringify(normalizePreferences(input.value));
  }
  return progress.answers[stepDefinitions[input.step - 1].field] === input.value;
}

export async function saveAssessmentStep(userId: string, input: SaveStep): Promise<Progress> {
  const current = await getAssessmentProgress(userId);
  if (isReplay(current, input)) return current;

  const { step, value, version } = input;
  const { answers } = current;
  const { field } = stepDefinitions[step - 1];
  if (current.nextStep !== step && !Object.hasOwn(answers, field)) {
    throw new AppError("STEP_OUT_OF_ORDER");
  }
  if (version !== current.version) throw new AppError("STALE_VERSION");

  const goal = input.step === 1 ? input.value : answers.goal;
  const weightKg = input.step === 5 ? input.value : answers.weightKg;
  const data: Prisma.AssessmentUpdateManyMutationInput = { [field]: input.step === 8 ? normalizePreferences(input.value) : value, version: { increment: 1 } };
  if (input.step === 6) {
    if (goal === undefined || weightKg === undefined || validateTargetWeight(goal, weightKg, input.value)) {
      throw new AppError("INVALID_TARGET", "value");
    }
  } else if ((step === 1 || step === 5) && goal !== undefined && weightKg !== undefined
    && answers.targetWeightKg !== undefined && validateTargetWeight(goal, weightKg, answers.targetWeightKg)) {
    data.targetWeightKg = null;
  }

  const saved = await prisma.$transaction(async (tx) => {
    const { count } = await tx.assessment.updateMany({ where: { userId, status: "DRAFT", version }, data });
    if (count === 0) return null;
    return projectProgress(await tx.assessment.findUniqueOrThrow({ where: { userId } }));
  });
  if (saved) return saved;

  const latest = await getAssessmentProgress(userId);
  if (isReplay(latest, input)) return latest;
  throw new AppError("STALE_VERSION");
}

const submitted = { status: "SUBMITTED", reportUrl: "/report" } as const;

export async function submitAssessment(userId: string, input: z.output<typeof submitAssessmentRequestSchema>, sessionId?: string) {
  return prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Pick<Assessment, "id" | "status" | "version">[]>`
      SELECT id, status, version FROM assessments WHERE user_id = ${userId}::uuid FOR UPDATE
    `;
    if (!locked) throw new AppError("INCOMPLETE");
    if (locked.status === "SUBMITTED") return submitted;
    if (locked.version !== input.version) throw new AppError("STALE_VERSION");

    const { goal, sex, age, heightCm, weightKg, targetWeightKg, workoutsPerWeek, preferences } =
      await tx.assessment.findUniqueOrThrow({ where: { id: locked.id } });
    if ([goal, sex, age, heightCm, weightKg, targetWeightKg, workoutsPerWeek].includes(null)) {
      throw new AppError("INCOMPLETE");
    }
    let storedPreferences;
    try { storedPreferences = readStoredPreferences(preferences); }
    catch { throw new AppError("INVALID_INPUT"); }
    const parsed = answersSchema.safeParse({
      goal, sex, age, heightCm, weightKg: Number(weightKg), targetWeightKg: Number(targetWeightKg),
      workoutsPerWeek, preferences: storedPreferences,
    });
    if (!parsed.success) throw new AppError("INVALID_INPUT");
    const answers = parsed.data;
    if (validateTargetWeight(answers.goal, answers.weightKg, answers.targetWeightKg)) {
      throw new AppError("INVALID_TARGET");
    }

    const submittedAt = new Date();
    const baseDate = submittedAt.toISOString().slice(0, 10);
    const result = evaluate(answers, baseDate);
    const notice = input.briefConsent && sessionId ? getBriefNotice(answers) : null;
    const briefGrant = notice?.enabled && notice.noticeVersion === input.briefConsent?.noticeVersion
      ? randomBytes(32).toString("base64url") : undefined;
    const grantData = briefGrant && notice && sessionId ? {
      briefGrantHash: createHash("sha256").update(briefGrant).digest("hex"),
      briefGrantExpiresAt: new Date(Date.now() + 5 * 60_000),
      briefGrantBinding: briefGrantBinding(sessionId, locked.version + 1, notice.noticeVersion, notice.payload),
    } : {};
    await tx.assessmentResult.create({
      data: {
        assessmentId: locked.id,
        ...grantData,
        bmi: result.bmi.toFixed(2),
        dailyKcal: result.dailyKcal,
        targetDate: new Date(`${result.targetDate}T00:00:00.000Z`),
        curve: result.curve,
        algorithmVersion: result.algorithmVersion,
        baseDate: new Date(`${baseDate}T00:00:00.000Z`),
      },
    });
    await tx.assessment.update({
      where: { id: locked.id },
      data: { status: "SUBMITTED", submittedAt, preferences: answers.preferences, version: { increment: 1 } },
    });
    return briefGrant ? { ...submitted, briefGrant } : submitted;
  }, { isolationLevel: "ReadCommitted" });
}
