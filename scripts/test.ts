import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { loadEnvConfig } from "@next/env";
import { testDatabaseUrl } from "./test-db-guard";

const windows = process.platform === "win32";
const children = new Set<ChildProcess>();
const shutdown = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => shutdown.abort(new Error("测试已中断")));
}

function start(script: string, args: string[], env: NodeJS.ProcessEnv) {
  shutdown.signal.throwIfAborted();
  const child = spawn(process.execPath, [resolve("node_modules", script), ...args], {
    env, stdio: "inherit", detached: !windows, windowsHide: true,
  });
  children.add(child);
  const completed = once(child, "exit").then(([code, signal]) => {
    if (code !== 0) throw new Error(`测试子进程退出（${code ?? signal}）`);
  });
  void completed.catch(() => {});
  return { child, completed };
}

async function stop(child: ChildProcess) {
  if (!child.pid || !children.delete(child)) return;
  if (windows) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const killer = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore", windowsHide: true,
    });
    await once(killer, "exit");
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    return;
  }
  await delay(500);
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // 进程组已经退出。
  }
}

async function run(script: string, args: string[], env: NodeJS.ProcessEnv) {
  const { child, completed } = start(script, args, env);
  const listener = new AbortController();
  try {
    await Promise.race([
      completed,
      once(shutdown.signal, "abort", { signal: listener.signal }).then(() => shutdown.signal.throwIfAborted()),
    ]);
  } finally {
    listener.abort();
    await stop(child);
  }
}

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  if (!address || typeof address === "string") throw new Error("无法分配测试服务端口");
  return address.port;
}

const vitest = "vitest/vitest.mjs";
const playwright = "playwright/cli.js";
const config = (name: string) => ["run", "--configLoader", "native", "--config", name];
const integration = (env: NodeJS.ProcessEnv) => run(vitest, config("vitest.integration.config.mjs"), env);
const e2e = (env: NodeJS.ProcessEnv) => run(playwright, ["test"], env);

async function checkExternalAi(baseUrl: string) {
  try {
    const response = await fetch(new URL("/api/health", baseUrl), {
      redirect: "error",
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(5_000)]),
    });
    if (response.ok) {
      const health = await response.json();
      if (health?.status === "ok" && (health.aiEnabled === false || health.aiProvider === "fake")) return;
    }
  } catch {
    // Missing or unreadable health metadata cannot establish that the target is safe.
  }
  throw new Error("External tests blocked: TEST_BASE_URL /api/health must confirm fake AI or disabled AI.");
}

async function serveAndTest(group: string, env: NodeJS.ProcessEnv) {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const service = start("next/dist/bin/next", ["dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    ...env, APP_ORIGIN: baseUrl, FORMA_TEST_SERVICE: "1", NEXT_TELEMETRY_DISABLED: "1",
  });
  const readiness = new AbortController();
  const signal = AbortSignal.any([readiness.signal, shutdown.signal]);
  try {
    const ready = async () => {
      for (const deadline = Date.now() + 90_000; Date.now() < deadline;) {
        signal.throwIfAborted();
        const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
        const response = await fetch(`${baseUrl}/api/health`, { signal: probeSignal }).catch(() => null);
        if (response?.ok && response.headers.has("x-request-id")) return;
        await delay(500, undefined, { signal });
      }
      throw new Error("测试服务启动超时");
    };
    await Promise.race([ready(), service.completed.then(() => { throw new Error("测试服务提前退出"); })]);
    const testEnv = { ...env, TEST_BASE_URL: baseUrl };
    if (group !== "e2e") await integration(testEnv);
    if (group !== "integration") await e2e(testEnv);
  } finally {
    readiness.abort();
    await stop(service.child);
  }
}

async function main() {
  const group = process.argv[2];
  if (!["all", "integration", "e2e"].includes(group)) throw new Error("未知的测试分组");
  loadEnvConfig(process.cwd());
  const url = testDatabaseUrl(process.env);
  const env: NodeJS.ProcessEnv = { ...process.env, AI_ENABLED: "true", AI_PROVIDER: "fake", AI_MODEL: "fake-deepseek-chat",
    AI_DAILY_LIMIT: "100", AI_POLICY_URL: "https://www.deepseek.com/privacy", DEMO_PAY_ENABLED: "true",
    OTEL_EXPORTER_OTLP_ENDPOINT: "",
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? resolve("playwright/.cache/browsers") };
  if (group !== "all" && env.TEST_BASE_URL) {
    await checkExternalAi(env.TEST_BASE_URL);
    const reused = { ...env, DATABASE_URL: url, DIRECT_URL: url, TEST_DATABASE_URL: url };
    await (group === "integration" ? integration(reused) : e2e(reused));
    return;
  }

  // 每次迁移从独立空 schema 开始，避免清除已有数据或干扰另一轮测试。
  const schema = `forma_test_${randomUUID().replaceAll("-", "")}`;
  const scopedUrl = new URL(url);
  scopedUrl.searchParams.set("schema", schema);
  const scoped = scopedUrl.toString();
  const testEnv = { ...env, DATABASE_URL: scoped, DIRECT_URL: scoped, TEST_DATABASE_URL: scoped };
  const admin = new PrismaClient({ datasourceUrl: url });
  let created = false;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    await run("prisma/build/index.js", ["migrate", "deploy"], testEnv);
    if (group === "all") await run(vitest, config("vitest.config.mjs"), testEnv);
    await serveAndTest(group, testEnv);
  } finally {
    try {
      if (created) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    } finally {
      await admin.$disconnect();
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "测试失败");
  process.exitCode = 1;
});
