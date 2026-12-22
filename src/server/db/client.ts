import "server-only";

import { PrismaClient } from "@prisma/client";

const globalDb = globalThis as typeof globalThis & { formaPrisma?: PrismaClient };

export const prisma = globalDb.formaPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalDb.formaPrisma = prisma;
