import { afterEach, expect, it, vi } from "vitest";
import { DeepSeekProvider, FakeProvider } from "../../src/server/ai/provider";
import { readAiConfig } from "../../src/server/ai/config";
import { buildInsightPrompt } from "../../src/server/ai/prompts";
import { validateInsightOutput } from "../../src/server/ai/validate";
import { registerTestSpanExporter, telemetry, type ExportedSpan } from "../../src/server/telemetry";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const tier = "brief" as const;
const payload = { goal: "maintain", activityBand: "low", changeBand: "none" } as const;
const input = { tier, payload, ...buildInsightPrompt(tier, payload) };

it("T12/T20 builds versioned prompts with only the supplied enums", async () => {
  expect(input.promptVersion).toBe("brief-v1");
  expect(input.systemPrompt).toContain("简体中文");
  expect(JSON.parse(input.userPrompt)).toStrictEqual(payload);
  const detailed = buildInsightPrompt("detailed", { ...payload, barrier: ["food"] });
  expect(detailed.promptVersion).toBe("detailed-v3");
  expect(detailed.systemPrompt).toContain("条件句");
  expect(JSON.parse(detailed.userPrompt)).toStrictEqual({ ...payload, barrier: ["food"] });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const fake = new FakeProvider();
  const a = await fake.generate(input);
  expect(a).toEqual(await fake.generate(input));
  expect(validateInsightOutput(tier, a.rawText)).toEqual({ summary: expect.any(String) });
  expect(fetch).not.toHaveBeenCalled();

  const generated = await fake.generate({ ...detailed, tier: "detailed", payload });
  const parsed = JSON.parse(generated.rawText);
  for (const firstWeek of [["散步"], ["散步", "伸展", "临床治疗"]]) {
    expect(() => validateInsightOutput("detailed", JSON.stringify({ ...parsed, firstWeek })))
      .toThrow(firstWeek.length === 1 ? "format_error" : "content_rejected");
  }
});

it("maps the fixed DeepSeek endpoint's rate limit without retrying or sending tools", async () => {
  const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", send);
  await expect(new DeepSeekProvider("deepseek-chat", "test-secret").generate(input))
    .rejects.toMatchObject({ category: "upstream_rate_limit" });
  expect(send).toHaveBeenCalledExactlyOnceWith("https://api.deepseek.com/chat/completions", expect.objectContaining({
    redirect: "error", signal: expect.any(AbortSignal),
  }));
  expect(JSON.parse(String(send.mock.calls[0][1].body))).toEqual({
    model: "deepseek-chat", response_format: { type: "json_object" },
    messages: [{ role: "system", content: input.systemPrompt }, { role: "user", content: input.userPrompt }],
  });
});

it("T16 disables incomplete production configuration and preserves a valid policy link", () => {
  expect(readAiConfig({ AI_ENABLED: "true", AI_MODEL: "deepseek-chat", AI_POLICY_URL: "invalid" }))
    .toMatchObject({ provider: null, policyUrl: "https://www.deepseek.com/privacy", dailyLimit: 100 });
  expect(readAiConfig({ AI_ENABLED: "true", AI_PROVIDER: "fake", AI_DAILY_LIMIT: "0" }).provider)
    .toBeInstanceOf(FakeProvider);
});

it("T19 filters attributes and drops free-form event, exception and status data before export", () => {
  const spans: ExportedSpan[] = [];
  const unregister = registerTestSpanExporter((span) => { spans.push(span); });
  try {
    const span = telemetry.startSpan("PII-sentinel", {
      attributes: { route: "POST /api/report/insights", tier: "brief", sessionId: "PII-sentinel" },
    });
    span.setAttribute("requestId", "text with PII-sentinel");
    span.setAttribute("inputTokens", -1);
    span.addEvent("PII-sentinel", { errorCategory: "PII-sentinel" });
    span.recordException(new Error("PII-sentinel"));
    span.setStatus({ code: 2, message: "PII-sentinel" });
    span.end();
    expect(spans).toHaveLength(1);
    expect(spans[0].attributes).toMatchObject({ route: "POST /api/report/insights", tier: "brief" });
    expect(spans[0].attributes).not.toHaveProperty("inputTokens");
    expect(JSON.stringify(spans)).not.toContain("PII-sentinel");
  } finally {
    unregister();
  }
});

it("T19 sends filtered OTLP JSON asynchronously to the configured collector", async () => {
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "https://collector.example");
  const send = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", send);
  telemetry.startSpan("model.generate", { attributes: { inputTokens: 19, prompt: "PII-sentinel" } }).end();
  expect(send).toHaveBeenCalledTimes(1);
  const [url, request] = send.mock.calls[0];
  expect(url.href).toBe("https://collector.example/v1/traces");
  expect(request.body).not.toContain("PII-sentinel");
  expect(JSON.parse(String(request.body)).resourceSpans[0].scopeSpans[0].spans[0]).toMatchObject({
    name: "model.generate",
    attributes: expect.arrayContaining([{ key: "inputTokens", value: { intValue: "19" } }]),
  });
});
