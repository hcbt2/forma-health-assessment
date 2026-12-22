import "server-only";

import { setTimeout as delay } from "node:timers/promises";
import type { InsightPayload, Tier } from "./projection";

export type ProviderInput = {
  tier: Tier;
  payload: InsightPayload;
  systemPrompt: string;
  userPrompt: string;
};
type ProviderOutput = { rawText: string; inputTokens?: number; outputTokens?: number };
export interface AiProvider {
  readonly name: "deepseek" | "fake";
  readonly model: string;
  generate(input: ProviderInput, signal?: AbortSignal): Promise<ProviderOutput>;
}
type UpstreamError = "upstream_timeout" | "upstream_rate_limit" | "upstream_error";
export class AiProviderError extends Error {
  constructor(readonly category: UpstreamError) {
    super(category);
  }
}

export class DeepSeekProvider implements AiProvider {
  readonly name = "deepseek";
  constructor(readonly model: string, private readonly apiKey: string) {}

  async generate(input: ProviderInput, signal?: AbortSignal): Promise<ProviderOutput> {
    const timeout = AbortSignal.timeout(15_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        redirect: "error",
        signal: combined,
        body: JSON.stringify({
          model: this.model,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: input.systemPrompt },
            { role: "user", content: input.userPrompt },
          ],
        }),
      });
      if (response.status === 429) throw new AiProviderError("upstream_rate_limit");
      if (!response.ok) throw new AiProviderError("upstream_error");
      const body = await response.json();
      const rawText: unknown = body?.choices?.[0]?.message?.content;
      if (typeof rawText !== "string") throw new AiProviderError("upstream_error");
      return { rawText, inputTokens: body.usage?.prompt_tokens, outputTokens: body.usage?.completion_tokens };
    } catch (error) {
      if (combined.aborted) throw new AiProviderError("upstream_timeout");
      if (error instanceof AiProviderError) throw error;
      throw new AiProviderError("upstream_error");
    }
  }
}

const movements = {
  home: "可以在家尝试扶椅起坐，不需要额外器械。",
  outdoors: "可以在户外沿熟悉的路线轻松步行。",
  gym: "可以在健身房尝试轻松骑车，选择舒适阻力。",
};
const actions = {
  time: "如果时间紧，可以在日程空隙安排简短活动。",
  consistency: "可以把活动接在平时容易记住的日常安排之后。",
  food: "如果准备饮食不方便，可以先备好喜欢的简单食材。",
};

export class FakeProvider implements AiProvider {
  readonly name = "fake";
  constructor(readonly model = "fake-deepseek-chat", private readonly options: {
    onCall?: (input: ProviderInput) => void;
    delayMs?: number;
    fault?: UpstreamError | "format_error" | "content_rejected";
    generate?: (input: ProviderInput, signal?: AbortSignal) => Promise<ProviderOutput>;
  } = {}) {}

  async generate(input: ProviderInput, signal?: AbortSignal): Promise<ProviderOutput> {
    this.options.onCall?.(input);
    if (this.options.delayMs) {
      await delay(this.options.delayMs, undefined, { signal }).catch(() => {
        throw new AiProviderError("upstream_timeout");
      });
    }
    if (this.options.generate) return this.options.generate(input, signal);
    const { fault } = this.options;
    if (fault === "format_error") return { rawText: "{" };
    if (fault && fault !== "content_rejected") throw new AiProviderError(fault);

    const summary = fault === "content_rejected" ? "保证达标" : "可以从容易坚持的饮食和活动习惯开始，留意身体感受，再慢慢调整。";
    if (input.tier === "brief") return { rawText: JSON.stringify({ summary }) };
    const { setting, barrier } = input.payload;
    const movement = setting?.length ? setting.map(value => movements[value]).join(" ") : "如果想多活动，可以从舒服的散步或伸展开始。";
    const action = barrier?.length ? actions[barrier[0]] : "如果想试试新习惯，可以挑一件做起来轻松的小事。";
    return { rawText: JSON.stringify({
      summary,
      nutrition: "可以挑选容易准备的食物，按自己的感受安排用餐。",
      movement,
      lifestyle: action,
      firstWeek: [movement, action, "可以简单记下哪种安排最舒服。"],
    }) };
  }
}
