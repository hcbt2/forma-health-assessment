import type { FullConfig } from "@playwright/test";

export default async function globalSetup(config: FullConfig) {
  const baseUrl =
    process.env.TEST_BASE_URL ??
    config.projects[0]?.use?.baseURL ??
    undefined;

  if (!baseUrl) {
    return;
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    throw new Error(
      `E2E 安全预检失败：无法访问 ${baseUrl}/api/health 以确认目标服务未启用真实大模型（${
        error instanceof Error ? error.message : String(error)
      }）。`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `E2E 安全预检失败：${baseUrl}/api/health 返回状态 ${response.status}，已中止测试以防触发真实模型调用。`,
    );
  }

  const data = (await response.json().catch(() => null)) as {
    aiEnabled?: unknown;
    aiProvider?: unknown;
  } | null;

  const isSafe =
    data !== null && (data.aiEnabled === false || data.aiProvider === "fake");

  if (!isSafe) {
    throw new Error(
      `E2E 安全预检拒绝执行：目标服务 ${baseUrl} 当前配置为 aiEnabled=${String(
        data?.aiEnabled,
      )}, aiProvider=${String(
        data?.aiProvider,
      )}，仅允许对未启用 AI 或使用 FakeProvider 的测试服务执行浏览器自动化测试。`,
    );
  }
}
