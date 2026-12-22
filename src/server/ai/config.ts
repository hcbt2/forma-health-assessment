import "server-only";

import { DeepSeekProvider, FakeProvider, type AiProvider } from "./provider";
import { NOTICE_VERSION } from "./prompts";

export type AiConfig = {
  provider: AiProvider | null;
  providerName: string;
  policyUrl: string;
  noticeVersion: string;
  dailyLimit: number;
};

const defaultPolicy = "https://www.deepseek.com/privacy";

export function readAiConfig(env: Record<string, string | undefined> = process.env): AiConfig {
  const kind = env.AI_PROVIDER?.trim() || "deepseek";
  const model = env.AI_MODEL?.trim();
  const key = env.AI_API_KEY?.trim();
  const limit = Number(env.AI_DAILY_LIMIT?.trim() || "100");
  let policyUrl = defaultPolicy;
  try {
    const url = new URL(env.AI_POLICY_URL ?? "");
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) policyUrl = url.href;
  } catch {
    // Keep a valid notice link even when generation is disabled.
  }
  let provider: AiProvider | null = null;
  const dailyLimit = Number.isSafeInteger(limit) && limit >= 0 && limit <= 2147483647 ? limit : 100;
  if (env.AI_ENABLED === "true") {
    if (kind === "fake") provider = new FakeProvider(model);
    if (kind === "deepseek" && model && key) provider = new DeepSeekProvider(model, key);
  }
  return {
    provider, providerName: kind === "fake" ? "FakeProvider" : "DeepSeek", policyUrl,
    noticeVersion: kind === "fake" ? NOTICE_VERSION + "-fake" : NOTICE_VERSION, dailyLimit,
  };
}
