import "server-only";

import { AppError } from "../http";

export function requireWriteOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null" || origin !== process.env.APP_ORIGIN) {
    throw new AppError("ORIGIN_DENIED");
  }
}
