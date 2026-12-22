import "server-only";

import { Prisma, type AiInsight, type InsightTier } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { readStoredPreferences, type Answers } from "../../contracts/assessment";
import { briefSchema, detailedSchema, insightsResponseSchema } from "../../contracts/insights";
import { readAiConfig, type AiConfig } from "../ai/config";
import { projectInsightPayload, type Tier } from "../ai/projection";
import { buildInsightPrompt } from "../ai/prompts";
import { AiProviderError, type AiProvider, type ProviderInput } from "../ai/provider";
import { InsightOutputError, validateInsightOutput } from "../ai/validate";
import { prisma } from "../db/client";
import { AppError } from "../http";
import { annotateSpan, withSpan } from "../telemetry";

const maxAttempts = 3;
const tiers = { brief: "BRIEF", detailed: "DETAILED" } as const;
const retentionText = "已通过校验的解读与最近一次授权记录随本次测评保存，清理测评时一并删除。服务商的数据保存规则见其数据政策。";

async function loadReport(userId: string) {
  const [assessment, subscription] = await Promise.all([
    prisma.assessment.findUnique({ where: { userId }, select: {
      status: true, version: true, goal: true, weightKg: true, targetWeightKg: true, workoutsPerWeek: true,
      preferences: true, result: { select: { id: true } },
    } }),
    prisma.subscription.findUnique({ where: { userId }, select: { subscriptionStatus: true } }),
  ]);
  if (assessment?.status !== "SUBMITTED" || !assessment.result) throw new AppError("NOT_SUBMITTED");
  const { goal, weightKg, targetWeightKg, workoutsPerWeek, preferences } = assessment;
  if (goal === null || weightKg === null || targetWeightKg === null || workoutsPerWeek === null) {
    throw new AppError("INTERNAL_ERROR");
  }
  return {
    resultId: assessment.result.id,
    version: assessment.version,
    full: subscription?.subscriptionStatus === "ACTIVE",
    answers: {
      goal, weightKg: weightKg.toNumber(), targetWeightKg: targetWeightKg.toNumber(), workoutsPerWeek,
      preferences: readStoredPreferences(preferences),
    },
  };
}

function isRunning(row: AiInsight, now: Date) {
  return row.status === "RUNNING" && row.leaseUntil !== null && row.leaseUntil > now;
}

function projectRow<T>(row: AiInsight | undefined, now: Date, schema: { parse(input: unknown): T }) {
  if (!row) return { state: "idle" as const };
  if (row.status === "READY") return { state: "ready" as const, content: schema.parse(row.content) };
  return { state: isRunning(row, now) ? "running" as const : "failed" as const };
}

export async function getInsights(userId: string, config = readAiConfig()) {
  const { resultId, full, answers } = await loadReport(userId);
  const rows = await prisma.aiInsight.findMany({
    where: { resultId, tier: { in: full ? ["BRIEF", "DETAILED"] : ["BRIEF"] } },
  });
  const now = new Date();
  const briefRow = rows.find(({ tier }) => tier === "BRIEF");
  const detailedRow = rows.find(({ tier }) => tier === "DETAILED");
  const activeRow = full ? detailedRow : briefRow;
  const brief = projectRow(briefRow, now, briefSchema);
  return insightsResponseSchema.parse({
    insights: full ? { access: "full", brief, detailed: projectRow(detailedRow, now, detailedSchema) }
      : { access: "free", brief },
    notice: {
      enabled: config.provider !== null, provider: config.providerName, policyUrl: config.policyUrl,
      noticeVersion: config.noticeVersion, payload: projectInsightPayload(answers, full ? "detailed" : "brief"),
      retentionText, remainingAttempts: Math.max(0, maxAttempts - (activeRow?.attemptCount ?? 0)),
    },
  });
}

export function briefGrantBinding(sessionId: string, version: number, noticeVersion: string, payload: unknown) {
  return createHash("sha256").update(JSON.stringify([sessionId, version, noticeVersion, payload])).digest("hex");
}

export function getBriefNotice(answers: Answers, config = readAiConfig()) {
  return {
    enabled: config.provider !== null, provider: config.providerName, policyUrl: config.policyUrl,
    noticeVersion: config.noticeVersion, payload: projectInsightPayload(answers, "brief"),
    retentionText, remainingAttempts: maxAttempts,
  };
}

type RequestInput = { tier: Tier; consent: boolean; noticeVersion: string; briefGrant?: string };

export async function authorizeInsight(userId: string, input: RequestInput, config = readAiConfig(), sessionId?: string) {
  if (!input.consent) throw new AppError("INSIGHT_FORBIDDEN");
  if (!config.provider) throw new AppError("AI_DISABLED");
  const { resultId, full, answers, version } = await loadReport(userId);
  if (input.tier !== (full ? "detailed" : "brief")) throw new AppError("INSIGHT_FORBIDDEN");
  if (input.noticeVersion !== config.noticeVersion) throw new AppError("NOTICE_OUTDATED");
  if (input.briefGrant && (input.tier !== "brief" || !sessionId)) throw new AppError("NOTICE_OUTDATED");
  const payload = projectInsightPayload(answers, input.tier);
  return {
    grant: input.briefGrant && sessionId ? {
      hash: createHash("sha256").update(input.briefGrant).digest("hex"),
      binding: briefGrantBinding(sessionId, version, config.noticeVersion, payload),
    } : undefined,
    userId, resultId, config, provider: config.provider, tier: input.tier,
    payload,
  };
}

type Authorized = Awaited<ReturnType<typeof authorizeInsight>>;
type Metadata = { provider: string; model: string; promptVersion: string };

async function lockInsight(tx: Prisma.TransactionClient, resultId: string, tier: InsightTier) {
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${resultId + ":" + tier}))`;
}

async function claimInsight(
  resultId: string, tier: InsightTier, config: AiConfig, metadata: Metadata, grant: Authorized["grant"],
) {
  return prisma.$transaction(async (tx) => {
    await lockInsight(tx, resultId, tier);
    if (grant) {
      const { count } = await tx.assessmentResult.updateMany({
        where: { id: resultId, briefGrantHash: grant.hash, briefGrantBinding: grant.binding,
          briefGrantExpiresAt: { gt: new Date() },
          assessment: { user: { NOT: { subscription: { is: { subscriptionStatus: "ACTIVE" } } } } } },
        data: { briefGrantHash: null, briefGrantBinding: null, briefGrantExpiresAt: null },
      });
      if (count !== 1) throw new AppError("NOTICE_OUTDATED");
    }
    const key = { resultId, tier };
    const row = await tx.aiInsight.findUnique({ where: { resultId_tier: key } });
    const now = new Date();
    if (row?.status === "READY") return { branch: "cache_hit" as const, row };
    if (row && isRunning(row, now)) return { branch: "already_running" as const, row };
    if ((row?.attemptCount ?? 0) >= maxAttempts) {
      annotateSpan({ branch: "personal_quota", errorCategory: "QUOTA_EXCEEDED" });
      throw new AppError("QUOTA_EXCEEDED");
    }
    const day = now.toISOString().slice(0, 10);
    const usage = await tx.$queryRaw<{ calls: number }[]>`
      INSERT INTO ai_daily_usage (day, calls)
      SELECT ${day}::date, 1 WHERE ${config.dailyLimit}::int > 0
      ON CONFLICT (day) DO UPDATE SET calls = ai_daily_usage.calls + 1
      WHERE ai_daily_usage.calls < ${config.dailyLimit}::int
      RETURNING calls`;
    if (!usage.length) {
      annotateSpan({ branch: "daily_quota", errorCategory: "QUOTA_EXCEEDED" });
      throw new AppError("QUOTA_EXCEEDED");
    }
    const claimedAt = new Date();
    const attempt = {
      ...metadata, noticeVersion: config.noticeVersion, consentedAt: claimedAt,
      attemptId: randomUUID(), leaseUntil: new Date(claimedAt.getTime() + 30_000),
      status: "RUNNING" as const, content: Prisma.DbNull, errorCode: null,
    };
    const claimed = row
      ? await tx.aiInsight.update({
        where: { resultId_tier: key, attemptId: row.attemptId, status: { not: "READY" } },
        data: { ...attempt, attemptCount: { increment: 1 } },
      })
      : await tx.aiInsight.create({ data: { ...key, ...attempt, attemptCount: 1 } });
    return { branch: "claimed" as const, row: claimed };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

async function generateWithTimeout(provider: AiProvider, input: ProviderInput) {
  const signal = AbortSignal.timeout(15_000);
  let onTimeout: () => void = () => {};
  const timeout = new Promise<never>((_, reject) => {
    onTimeout = () => reject(new AiProviderError("upstream_timeout"));
    signal.addEventListener("abort", onTimeout, { once: true });
  });
  try {
    return await Promise.race([provider.generate(input, signal), timeout]);
  } finally {
    signal.removeEventListener("abort", onTimeout);
  }
}

export async function generateInsight(
  authorized: Authorized,
  buildPrompt = buildInsightPrompt,
) {
  const { userId, resultId, tier, payload, config, provider } = authorized;
  const prompt = buildPrompt(tier, payload);
  const metadata = { provider: provider.name, model: provider.model, promptVersion: prompt.promptVersion };
  const dbTier = tiers[tier];
  const claim = await withSpan("insight.claim", async () => {
    annotateSpan({ tier });
    try {
      const claimed = await claimInsight(resultId, dbTier, config, metadata, authorized.grant);
      const { row, branch } = claimed;
      annotateSpan({ branch, attemptId: row.attemptId, provider: row.provider, model: row.model,
        promptVersion: row.promptVersion });
      return claimed;
    } catch (error) {
      if (!(error instanceof AppError)) annotateSpan({ branch: "claim_failed", errorCategory: "persist_error" });
      throw error;
    }
  });
  const { row, branch } = claim;
  const tags = { tier, attemptId: row.attemptId, provider: row.provider, model: row.model, promptVersion: row.promptVersion };
  annotateSpan({ ...tags, branch });
  const response = async (status: number) => ({ status, body: await getInsights(userId, config) });
  if (branch !== "claimed") return response(branch === "cache_hit" ? 200 : 202);

  const where = { resultId, tier: dbTier, attemptId: row.attemptId, status: "RUNNING" as const };
  let content: ReturnType<typeof validateInsightOutput> | undefined;
  let failure: string | undefined;
  try {
    const generated = await withSpan("model.generate", async () => {
      annotateSpan(tags);
      try {
        const output = await generateWithTimeout(provider, { ...prompt, tier, payload });
        annotateSpan({ inputTokens: output.inputTokens, outputTokens: output.outputTokens });
        return output;
      } catch (error) {
        failure = error instanceof AiProviderError ? error.category : "upstream_error";
        annotateSpan({ errorCategory: failure });
        throw error;
      }
    });
    content = await withSpan("output.validate", () => {
      annotateSpan(tags);
      try {
        return validateInsightOutput(tier, generated.rawText);
      } catch (error) {
        failure = error instanceof InsightOutputError ? error.category : "format_error";
        annotateSpan({ errorCategory: failure });
        throw error;
      }
    });
  } catch {
    // Record only the classified failure in the conditional write below.
  }

  const persisted = await withSpan("insight.persist", async () => {
    annotateSpan(tags);
    const save = (data: Prisma.AiInsightUpdateManyMutationInput) => prisma.$transaction(async (tx) => {
      await lockInsight(tx, resultId, dbTier);
      return tx.aiInsight.updateMany({ where, data });
    });
    try {
      const update = await save(content
        ? { status: "READY", content, leaseUntil: null, errorCode: null }
        : { status: "FAILED", content: Prisma.DbNull, leaseUntil: null, errorCode: failure ?? "upstream_error" },
      );
      annotateSpan({ branch: update.count ? (content ? "ready" : "failed") : "superseded", errorCategory: failure });
      return update.count > 0;
    } catch {
      failure = "persist_error";
      annotateSpan({ branch: "failed", errorCategory: failure });
      // A reachable database can still accept a FAILED transition after a rejected READY write.
      await save({ status: "FAILED", content: Prisma.DbNull, leaseUntil: null, errorCode: failure }).catch(() => {});
      throw new AppError("AI_FAILED");
    }
  });
  if (!persisted) {
    annotateSpan({ branch: "superseded" });
    const current = await prisma.aiInsight.findUnique({
      where: { resultId_tier: { resultId, tier: dbTier } }, select: { status: true },
    });
    if (current?.status === "READY") return response(200);
  }
  if (!content || !persisted) {
    annotateSpan({ branch: persisted ? "failed" : "superseded", errorCategory: failure });
    throw new AppError("AI_FAILED");
  }
  annotateSpan({ branch: "ready" });
  return response(200);
}
