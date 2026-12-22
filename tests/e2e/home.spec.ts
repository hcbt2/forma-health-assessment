import { expect, test } from "@playwright/test";

test("首访首页建立匿名会话，返回首页复用会话显示继续测评", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("heading", { name: "从你的目标开始" })).toBeVisible();

  const subtitle = page.getByText("看懂目标差距，找到这周能做的一件事");
  await expect(subtitle).toBeVisible();
  expect(await subtitle.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);

  // 标注为“示例”的报告预览卡、7天 Cookie 保存与非医疗声明
  await expect(page.locator("#report-example")).toBeVisible();
  await expect(page.locator("#report-example").getByText("示例", { exact: true })).toBeVisible();
  await expect(page.getByText(/7 天/)).toBeVisible();
  await expect(page.getByText(/清除 Cookie 后将无法找回/)).toBeVisible();
  await expect(page.getByText(/不构成任何医疗/)).toBeVisible();

  // 无横向滚动
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // 主操作按钮 >= 48px
  const startButton = page.getByRole("button", { name: "开始测评" });
  await expect(startButton).toBeVisible();
  expect((await startButton.boundingBox())?.height).toBeGreaterThanOrEqual(48);

  // 点击开始测评触发 POST /api/session（{}）并进入 /quiz
  const sessionResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/session") && res.request().method() === "POST",
  );
  await startButton.click();
  const sessionResponse = await sessionResponsePromise;
  expect(sessionResponse.status()).toBe(201);
  expect(sessionResponse.request().postData()).toBe("{}");
  expect(await sessionResponse.json()).toEqual({ status: "DRAFT" });

  await expect(page).toHaveURL(/\/quiz$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "你的核心目标是什么？" })).toBeVisible();
  await expect(page.getByText("必填第 1 / 7 步")).toBeVisible();

  // 校验 HttpOnly Cookie 已设置且未泄漏至 localStorage / sessionStorage / URL
  const cookies = await page.context().cookies();
  const sessionCookie = cookies.find((c) => c.name === "sessionId");
  expect(sessionCookie).toBeDefined();
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");
  expect(sessionCookie?.path).toBe("/");

  const leakedInStorage = await page.evaluate((token) => {
    const ls = JSON.stringify(localStorage);
    const ss = JSON.stringify(sessionStorage);
    return ls.includes(token) || ss.includes(token) || window.location.href.includes(token);
  }, sessionCookie!.value);
  expect(leakedInStorage).toBe(false);

  // 返回首页应自动检测已有草稿会话并显示“继续测评”
  await page.getByRole("link", { name: "返回首页" }).click();
  await expect(page).toHaveURL(/\/$/);
  const continueButton = page.getByRole("button", { name: "继续测评" });
  await expect(continueButton).toBeVisible();
  expect((await continueButton.boundingBox())?.height).toBeGreaterThanOrEqual(48);

  // 点击“继续测评”直接回到 /quiz 且不重新创建会话
  let extraSessionPost = false;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/session") && req.method() === "POST") {
      extraSessionPost = true;
    }
  });
  await continueButton.click();
  await expect(page).toHaveURL(/\/quiz$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "你的核心目标是什么？" })).toBeVisible();
  expect(extraSessionPost).toBe(false);
});

test("网络或服务端异常时显示重试入口，不误判为新访客", async ({ page }) => {
  let failOnce = true;
  await page.route("**/api/assessment", async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "INTERNAL_ERROR",
            message: "服务暂时无法处理请求，请稍后重试",
            requestId: "00000000-0000-4000-8000-000000000000",
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto("/");
  await expect(page.getByRole("alert").filter({ hasText: "连接遇到一点问题" })).toBeVisible();
  await expect(page.getByRole("button", { name: "开始测评" })).toHaveCount(0);

  const retryButton = page.getByRole("button", { name: "重试连接" });
  await expect(retryButton).toBeVisible();
  await retryButton.click();

  await expect(page.getByRole("button", { name: "开始测评" })).toBeVisible();
});

test("已提交测评会话访问首页显示查看报告", async ({ page }) => {
  await page.route("**/api/assessment", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "SUBMITTED",
        version: 8,
        answers: {},
        nextStep: null,
      }),
    });
  });
  await page.route("**/api/report", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access: "free",
        summary: { bmi: 26.12, deltaKg: -15 },
        requiresPayment: true,
      }),
    });
  });

  await page.goto("/");
  const reportButton = page.getByRole("button", { name: "查看报告" });
  await expect(reportButton).toBeVisible();
  await reportButton.click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByRole("heading", { name: "你的健康测评摘要" })).toBeVisible();
});
