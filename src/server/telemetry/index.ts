import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { after } from "next/server";
import {
  ROOT_CONTEXT, TraceFlags, isSpanContextValid, trace,
  type Context, type Span, type SpanOptions, type Tracer, type TracerProvider,
} from "@opentelemetry/api";

const keys = [
  "route", "requestId", "traceId", "spanId", "parentSpanId", "attemptId", "serviceVersion",
  "tier", "provider", "model", "promptVersion", "branch", "durationMs", "errorCategory",
  "inputTokens", "outputTokens", "httpStatus",
] as const;
type Key = typeof keys[number];
type Attributes = Partial<Record<Key, string | number>>;
export type ExportedSpan = {
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: Attributes;
};
type Exporter = (span: ExportedSpan) => void | Promise<void>;

const active = new AsyncLocalStorage<Context>();
const testExporters = new Set<Exporter>();
const serviceVersion = process.env.npm_package_version ?? "0.1.0";

export function registerTestSpanExporter(exporter: Exporter) {
  testExporters.add(exporter);
  return () => { testExporters.delete(exporter); };
}

function filter(attributes: Record<string, unknown>): Attributes {
  const safe: Attributes = {};
  for (const key of keys) {
    const value = attributes[key];
    if (["inputTokens", "outputTokens", "httpStatus", "durationMs"].includes(key)) {
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) safe[key] = value;
    } else if (typeof value === "string" && (
      key === "route" ? /^[A-Z]+ \/[a-zA-Z0-9/_-]*$/.test(value) : /^[a-zA-Z0-9_.:-]{1,100}$/.test(value)
    )) {
      safe[key] = value;
    }
  }
  return safe;
}

async function exportOtlp(endpoint: string, span: ExportedSpan) {
  const { traceId, spanId, parentSpanId } = span.attributes;
  const url = new URL(endpoint);
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/v1/traces") ? path : path + "/v1/traces";
  const attributes = Object.entries(span.attributes).map(([key, value]) => ({
    key, value: typeof value === "number" ? { intValue: String(value) } : { stringValue: value },
  }));
  const response = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(3000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "forma" } }] },
      scopeSpans: [{ scope: { name: "forma" }, spans: [{
        ...span, traceId, spanId, parentSpanId, attributes,
      }] }],
    }] }),
  });
  await response.body?.cancel();
}

function deliver(span: ExportedSpan) {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (endpoint && !testExporters.size) {
    const send = () => exportOtlp(endpoint, span).catch(() => {});
    try {
      after(send);
    } catch {
      // Direct callers can run outside a Next.js request.
      void send();
    }
    return;
  }
  const target: Exporter = (data) => console.info(JSON.stringify(data));
  for (const exporter of testExporters.size ? testExporters : [target]) {
    try {
      void Promise.resolve(exporter({ ...span, attributes: { ...span.attributes } })).catch(() => {});
    } catch {
      // Export failures cannot affect the request.
    }
  }
}

const operationNames = new Set(["auth.check", "insight.claim", "model.generate", "output.validate", "insight.persist"]);

function startSpan(name: string, options: SpanOptions = {}, context = active.getStore() ?? ROOT_CONTEXT): Span {
  const parent = options.root ? undefined : trace.getSpanContext(context);
  const spanContext = {
    traceId: parent && isSpanContextValid(parent) ? parent.traceId : randomBytes(16).toString("hex"),
    spanId: randomBytes(8).toString("hex"),
    traceFlags: TraceFlags.SAMPLED,
  };
  const parentAttributes = trace.getSpan(context);
  const inherited = parentAttributes && spanAttributes.get(parentAttributes);
  const attributes: Record<string, unknown> = {
    route: inherited?.route, requestId: inherited?.requestId, ...options.attributes,
  };
  const clock = process.hrtime.bigint();
  const started = BigInt(Date.now()) * 1_000_000n;
  let ended = false;
  const span: Span = {
    spanContext: () => spanContext,
    setAttribute(key, value) { attributes[key] = value; return this; },
    setAttributes(values) { Object.assign(attributes, values); return this; },
    // Event names, exception data, links and status messages can contain arbitrary text.
    addEvent() { return this; },
    addLink() { return this; },
    addLinks() { return this; },
    setStatus() { return this; },
    updateName() { return this; },
    recordException() {},
    isRecording: () => !ended,
    end() {
      if (ended) return;
      ended = true;
      const elapsed = process.hrtime.bigint() - clock;
      const safe = filter({
        ...attributes, traceId: spanContext.traceId, spanId: spanContext.spanId,
        parentSpanId: parent?.spanId, serviceVersion, durationMs: Number(elapsed / 1_000_000n),
      });
      deliver({
        name: operationNames.has(name) ? name : String(safe.route ?? "request"),
        startTimeUnixNano: String(started), endTimeUnixNano: String(started + elapsed), attributes: safe,
      });
    },
  };
  spanAttributes.set(span, attributes);
  return span;
}

const spanAttributes = new WeakMap<Span, Record<string, unknown>>();
const tracer: Tracer = {
  startSpan,
  startActiveSpan<T>(name: string, ...args: [
    (span: Span) => T,
  ] | [SpanOptions, (span: Span) => T] | [SpanOptions, Context, (span: Span) => T]): T {
    const options = args.length === 1 ? undefined : args[0];
    const context = args.length === 3 ? args[1] : active.getStore() ?? ROOT_CONTEXT;
    const callback = args.length === 3 ? args[2] : args.length === 2 ? args[1] : args[0];
    const span = startSpan(name, options, context);
    return active.run(trace.setSpan(options?.root ? ROOT_CONTEXT : context, span), () => callback(span));
  },
};
const provider: TracerProvider = { getTracer: () => tracer };

export const telemetry = provider.getTracer("forma");

export function annotateSpan(attributes: Attributes) {
  const context = active.getStore();
  if (context) trace.getSpan(context)?.setAttributes(attributes);
}

export function withSpan<T>(name: string, work: () => T | Promise<T>) {
  return telemetry.startActiveSpan(name, async (span) => {
    try {
      return await work();
    } finally {
      span.end();
    }
  });
}
