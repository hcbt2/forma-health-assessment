import { expect, test, type Page } from "@playwright/test";

async function completeQuizToReview(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "开始测评" }).click();
  await expect(page).toHaveURL(/\/quiz$/);

  await page.getByRole("radio", { name: /减重/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByRole("radio", { name: /男性/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("年龄").fill("25");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("身高").fill("175");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("当前体重").fill("80");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("目标体重").fill("65");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByRole("textbox", { name: "每周运动天数" }).fill("3");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByRole("button", { name: "跳过" }).click();
  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
}

test("完整提交流程进入免费报告页，白名单零泄露且双向路由守卫生效", async ({ page }) => {
  await completeQuizToReview(page);

  // 草稿态访问 /report 自动退回 /quiz（双向路由守卫）
  await page.goto("/report");
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();

  // 监听提交与免费报告网络响应（T08-free）
  const submitResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/assessment/submit") && res.request().method() === "POST",
  );
  const reportResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/report") && res.request().method() === "GET",
  );

  await page.getByRole("button", { name: "确认提交并生成报告" }).click();

  const submitRes = await submitResponsePromise;
  expect(submitRes.status()).toBe(200);
  const submitRaw = await submitRes.text();
  expect(JSON.parse(submitRaw)).toEqual({ status: "SUBMITTED", reportUrl: "/report" });
  expect(submitRaw).not.toMatch(/dailyKcal|targetDate|curve/);

  await expect(page).toHaveURL(/\/report$/);

  const reportRes = await reportResponsePromise;
  expect(reportRes.status()).toBe(200);
  const reportRaw = await reportRes.text();
  expect(JSON.parse(reportRaw)).toEqual({
    access: "free",
    summary: { bmi: 26.12, deltaKg: -15 },
    requiresPayment: true,
  });
  expect(reportRaw).not.toMatch(/dailyKcal|targetDate|curve/);

  // 免费报告核心摘要与锁定项展示
  await expect(page.getByRole("heading", { name: "你的健康测评摘要" })).toBeVisible();
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
  await expect(page.getByTestId("summary-delta-value")).toHaveText("-15 kg");

  for (const title of [
    "每日维持能量估算",
    "目标预测日期",
    "每周变化趋势图",
    "AI 详细解读与首周行动",
  ]) {
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  }

  // 检查页面 HTML 源码及 SSR 响应中不含付费字段键名
  const domHtml = await page.content();
  expect(domHtml).not.toMatch(/dailyKcal|targetDate|curve/);

  const ssrResponse = await page.request.get("/report");
  expect(ssrResponse.status()).toBe(200);
  const ssrHtml = await ssrResponse.text();
  expect(ssrHtml).not.toMatch(/dailyKcal|targetDate|curve/);

  // 点击“解锁完整报告”可打开权益弹窗并可关闭
  await page.getByRole("button", { name: "解锁完整报告" }).click();
  await expect(page.getByRole("dialog", { name: "解锁Forma 完整健康报告" })).toBeVisible();
  await page.getByRole("button", { name: "暂不解锁" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // 已提交访问 /quiz 自动导向 /report（双向路由守卫）
  await page.goto("/quiz");
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
});

test("免费报告页在 375px 手机与 1440px 桌面均无横向溢出且无会话访问回首页", async ({ browser }) => {
  // 无会话访问 /report 自动回首页
  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  await guestPage.goto("/report");
  await expect(guestPage).toHaveURL(/\/$/);
  await guestContext.close();

  // 有提交报告时的移动端与桌面端布局检查
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await completeQuizToReview(page);
  await page.getByRole("button", { name: "确认提交并生成报告" }).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");

  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBe(false);

  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(desktopOverflow).toBe(false);

  await context.close();
});
