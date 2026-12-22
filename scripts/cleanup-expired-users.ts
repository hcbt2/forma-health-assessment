import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";

loadEnvConfig(process.cwd());

const prisma = new PrismaClient();

async function main() {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  // Clean up non-demo users whose sessions have all expired (or were created >7 days ago with no active session).
  // Public read-only demo samples (isDemo = true) are strictly preserved.
  const expiredUsers = await prisma.user.findMany({
    where: {
      isDemo: false,
      createdAt: { lt: sevenDaysAgo },
      sessions: {
        none: {
          revokedAt: null,
          expiresAt: { gt: now },
        },
      },
    },
    select: { id: true },
  });

  if (expiredUsers.length === 0) {
    console.log("Expired non-demo users cleaned: 0");
    return;
  }

  const result = await prisma.user.deleteMany({
    where: {
      id: { in: expiredUsers.map((u) => u.id) },
      isDemo: false,
    },
  });

  console.log(`Expired non-demo users cleaned: ${result.count}`);
}

main()
  .catch((error) => {
    console.error("Failed to clean expired demo users:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
