import "server-only";

import { telemetry } from "../telemetry";
import type { z } from "zod";
import { errors, type ErrorCode, type ErrorEnvelope } from "../../contracts/errors";

export class AppError extends Error {
  constructor(readonly code: ErrorCode, readonly field?: string) {
    super(errors[code].message);
  }
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new AppError("UNSUPPORTED_MEDIA_TYPE");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError("INVALID_JSON");
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // Only report schema paths, never caller-supplied unknown keys.
    const field = issue.path.map(String).join(".") || "body";
    throw new AppError("INVALID_INPUT", field);
  }
  return parsed.data;
}

type HttpResult = { body: object; status?: number; headers?: HeadersInit };

export function withHttp(
  route: string,
  handler: (request: Request, context: { requestId: string }) => HttpResult | Promise<HttpResult>,
) {
  return async (request: Request) => {
    const requestId = crypto.randomUUID();
    const headers = { "X-Request-Id": requestId, "Cache-Control": "private, no-store" };
    return telemetry.startActiveSpan(route, { root: true, attributes: { route, requestId } }, async (span) => {
      try {
        const { body, status = 200, headers: handlerHeaders } = await handler(request, { requestId });
        const responseHeaders = new Headers(handlerHeaders);
        for (const [name, value] of Object.entries(headers)) responseHeaders.set(name, value);
        span.setAttribute("httpStatus", status);
        return Response.json(body, { status, headers: responseHeaders });
      } catch (cause) {
        const code = cause instanceof AppError ? cause.code : "INTERNAL_ERROR";
        const { status, message } = errors[code];
        const body: ErrorEnvelope = { error: { code, message, requestId } };
        if (cause instanceof AppError && cause.field) body.error.field = cause.field;
        span.setAttribute("httpStatus", status);
        span.setAttribute("errorCategory", code);
        return Response.json(body, { status, headers });
      } finally {
        span.end();
      }
    });
  };
}
