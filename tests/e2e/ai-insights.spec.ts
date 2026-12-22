import { expect, test, type Page } from "@playwright/test";

async function fillAndSubmitGoldenQuiz(
  page: Page,
  preferences?: { setting?: "居家" | "户外" | "健身房"; barrier?: "时间不足" | "难以坚持" | "饮食管理困难" },
  authorize = false,
) {
  await page.goto("/");
  const startBtn = page.getByRole("button", { name: "开始测评" });
  await expect(startBtn).toBeEnabled({ timeout: 15_000 });
  await startBtn.click();
  await expect(page).toHaveURL(/\/quiz$/, { timeout: 15_000 });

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

  if (preferences?.setting || preferences?.barrier) {
    if (preferences.setting) {
      await page.getByRole("button", { name: new RegExp(preferences.setting) }).click();
    }
    if (preferences.barrier) {
      await page.getByRole("button", { name: new RegExp(preferences.barrier) }).click();
    }
    await page.getByRole("button", { name: "保存偏好并核对" }).click();
  } else {
    await page.getByRole("button", { name: "跳过" }).click();
  }

  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
  if (authorize) await page.getByRole("checkbox", { name: /第三方 AI 服务/ }).check();
  await page.getByRole("button", { name: "提交并查看免费报告" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
}

async function unlockViaCheckout(page: Page) {
  await page.getByRole("button", { name: "解锁完整报告" }).click();
  const confirmBtn = page.getByRole("button", { name: "确认模拟支付" });
  await expect(confirmBtn).toBeEnabled({ timeout: 15_000 });
  await confirmBtn.click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
}

test("T15-A 先拒绝再同意生成免费摘要，支付后单独授权详细解读并刷新保留缓存", async ({ page }) => {
  test.setTimeout(90_000);
  await fillAndSubmitGoldenQuiz(page, { setting: "居家", barrier: "时间不足" });

  let postCount = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/report/insights" && req.method() === "POST") {
      postCount += 1;
    }
  });

  // 免费报告先出现核心数值，随后异步展示 AI 摘要入口
  const briefCta = page.getByRole("button", { name: "获取免费 AI 解读" });
  await expect(briefCta).toBeVisible({ timeout: 15_000 });

  // 打开授权弹窗，默认未勾选，展示外发白名单（免费档不含 setting/barrier）
  await briefCta.click();
  const modal = page.getByTestId("ai-consent-modal");
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("ai-consent-provider")).toHaveCount(0);
  await expect(page.getByTestId("ai-consent-policy-link")).toHaveAttribute("href", /^https?:\/\//);
  await expect(page.getByTestId("ai-consent-retention")).not.toBeEmpty();
  await expect(page.getByTestId("ai-consent-payload-goal")).toContainText("减重");
  await expect(page.getByTestId("ai-consent-payload-activityBand")).toContainText("中");
  await expect(page.getByTestId("ai-consent-payload-changeBand")).toContainText("大");
  await expect(page.getByTestId("ai-consent-payload-setting")).toHaveCount(0);
  await expect(page.getByTestId("ai-consent-payload-barrier")).toHaveCount(0);

  const checkbox = modal.getByRole("checkbox");
  await expect(checkbox).not.toBeChecked();
  await expect(modal.getByRole("button", { name: "同意并生成" })).toBeDisabled();

  // 先点击“暂不生成”，零外发
  await modal.getByRole("button", { name: "暂不生成" }).click();
  await expect(modal).toHaveCount(0);
  expect(postCount).toBe(0);

  // 再次打开并勾选同意生成免费摘要
  await briefCta.click();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("checkbox")).not.toBeChecked();
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  await expect(page.getByTestId("ai-brief-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-generated-badge")).toHaveText("AI 生成");
  await expect(page.getByTestId("ai-brief-summary")).not.toBeEmpty();
  expect(postCount).toBe(1);

  // 支付解锁完整报告：仍可见此前免费摘要，但详细解读需另行授权，绝不自动 POST
  await unlockViaCheckout(page);
  await page.getByText("查看此前的免费解读").click();
  await expect(page.getByTestId("ai-brief-card")).toBeVisible();
  const detailedCta = page.getByRole("button", { name: "生成 AI 详细解读" });
  await expect(detailedCta).toBeVisible({ timeout: 15_000 });
  expect(postCount).toBe(1);

  // 会员详细版授权弹窗展示已选 setting/barrier，默认未勾选
  await detailedCta.click();
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("ai-consent-payload-setting")).toContainText("居家");
  await expect(page.getByTestId("ai-consent-payload-barrier")).toContainText("时间");
  await expect(modal.getByRole("checkbox")).not.toBeChecked();
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  // 详细版展示 AI 生成标识与四项内容 + 3 条首周行动，且不重复显示旧 brief 卡片
  await expect(page.getByTestId("ai-detailed-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-brief-card")).toHaveCount(0);
  await expect(page.getByTestId("ai-detailed-card").getByTestId("ai-generated-badge")).toHaveText("AI 生成");
  await expect(page.getByTestId("ai-detailed-summary")).not.toBeEmpty();
  await expect(page.getByTestId("ai-detailed-nutrition")).not.toBeEmpty();
  await expect(page.getByTestId("ai-detailed-movement")).not.toBeEmpty();
  await expect(page.getByTestId("ai-detailed-lifestyle")).not.toBeEmpty();
  await expect(page.getByTestId("ai-detailed-first-week").locator("li")).toHaveCount(3);
  expect(postCount).toBe(2);

  // 刷新后直接命中缓存，不再发起 POST
  await page.reload();
  await expect(page.getByTestId("ai-detailed-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-detailed-first-week").locator("li")).toHaveCount(3);
  expect(postCount).toBe(2);
});

test("T15-B 直接支付未生成免费摘要时，一次授权直接生成详细版", async ({ page }) => {
  test.setTimeout(90_000);
  await fillAndSubmitGoldenQuiz(page);
  await unlockViaCheckout(page);

  const detailedCta = page.getByRole("button", { name: "生成 AI 详细解读" });
  await expect(detailedCta).toBeVisible({ timeout: 15_000 });
  await detailedCta.click();

  const modal = page.getByTestId("ai-consent-modal");
  // 未选偏好时（Sample C）不展示 setting / barrier
  await expect(page.getByTestId("ai-consent-payload-setting")).toHaveCount(0);
  await expect(page.getByTestId("ai-consent-payload-barrier")).toHaveCount(0);

  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  await expect(page.getByTestId("ai-detailed-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-detailed-summary")).not.toBeEmpty();
  await expect(page.getByTestId("ai-detailed-first-week").locator("li")).toHaveCount(3);
});

test("T15-C 免费摘要生成期间继续支付不串档且丢弃过时免费响应", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  await fillAndSubmitGoldenQuiz(page);

  const briefCta = page.getByRole("button", { name: "获取免费 AI 解读" });
  await expect(briefCta).toBeVisible({ timeout: 15_000 });

  // 延迟免费 POST 响应以模拟生成中并发支付
  let releaseBriefPost!: () => void;
  let briefPostIntercepted!: () => void;
  const interceptedPromise = new Promise<void>((resolve) => {
    briefPostIntercepted = resolve;
  });

  await page.route("**/api/report/insights", async (route) => {
    if (route.request().method() === "POST") {
      briefPostIntercepted();
      await new Promise<void>((resolve) => {
        releaseBriefPost = resolve;
      });
      await route.continue();
      return;
    }
    await route.continue();
  });

  await briefCta.click();
  const modal = page.getByTestId("ai-consent-modal");
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();
  await interceptedPromise;

  // 在另一标签页完成支付，随后在当前页释放迟到响应并切回报告
  const payTab = await context.newPage();
  await payTab.goto("/report");
  await unlockViaCheckout(payTab);

  // 切回原页触发静默刷新报告为 full，再释放旧的 brief POST
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395", { timeout: 15_000 });

  releaseBriefPost();
  await expect(page.getByRole("button", { name: "生成 AI 详细解读" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "解锁完整报告" })).toHaveCount(0);

  await context.close();
});

test("T15-D 服务关闭时明确标注通用说明，核心报告与支付入口不受影响", async ({ page }) => {
  test.setTimeout(90_000);
  await fillAndSubmitGoldenQuiz(page);

  await page.route("**/api/report/insights", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          insights: { access: "free", brief: { state: "idle" } },
          notice: {
            enabled: false,
            provider: "DeepSeek",
            policyUrl: "https://www.deepseek.com/privacy",
            noticeVersion: "1",
            payload: { goal: "lose", activityBand: "medium", changeBand: "large" },
            retentionText: "随演示数据 7 天清理",
            remainingAttempts: 3,
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.reload();
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
  await expect(page.getByTestId("ai-fallback-section")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("generic-fallback-badge")).toHaveText("通用说明");
  await expect(page.getByTestId("ai-generated-badge")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "解锁完整报告" })).toBeEnabled();
});

test("T16 模拟上游超时/限流/校验失败展示通用说明，不阻断核心报告与支付，手动重试成功", async ({ page }) => {
  test.setTimeout(90_000);
  await fillAndSubmitGoldenQuiz(page);

  const briefCta = page.getByRole("button", { name: "获取免费 AI 解读" });
  await expect(briefCta).toBeVisible({ timeout: 15_000 });

  // 第一次 POST 模拟 502 AI_FAILED（超时/校验失败）
  let failOnce = true;
  await page.route("**/api/report/insights", async (route) => {
    if (route.request().method() === "POST" && failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "AI_FAILED",
            message: "解读生成失败，请稍后重试",
            requestId: "00000000-0000-4000-8000-000000000016",
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await briefCta.click();
  const modal = page.getByTestId("ai-consent-modal");
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  // 失败后明确展示“通用说明”，核心报告和解锁按钮依然可用
  await expect(page.getByTestId("ai-fallback-section")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("generic-fallback-badge")).toHaveText("通用说明");
  await expect(page.getByTestId("ai-generated-badge")).toHaveCount(0);
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
  await expect(page.getByRole("button", { name: "解锁完整报告" })).toBeEnabled();

  // 手动重新授权并重试 -> 放行到 FakeProvider -> 生成成功
  await page.getByRole("button", { name: "重新授权并重试" }).click();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("checkbox")).not.toBeChecked();
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  await expect(page.getByTestId("ai-brief-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-generated-badge")).toHaveText("AI 生成");
  await expect(page.getByTestId("ai-brief-summary")).not.toBeEmpty();
});

test("授权弹窗 409 NOTICE_OUTDATED 弹窗内可见提示且重新确认后带新版本提交；免费弹窗不会静默升级为详细档位", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  await fillAndSubmitGoldenQuiz(page);

  const briefCta = page.getByRole("button", { name: "获取免费 AI 解读" });
  await expect(briefCta).toBeVisible({ timeout: 15_000 });

  // 1. 409 NOTICE_OUTDATED：弹窗保持打开、可见刷新提示、要求重新勾选并用新 noticeVersion 提交
  let postAttempt = 0;
  let refreshWithNewVersion = false;
  const sentBodies: Array<{ tier?: string; noticeVersion?: string }> = [];

  await page.route("**/api/report/insights", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      postAttempt += 1;
      const body = JSON.parse(route.request().postData() ?? "{}") as {
        tier?: string;
        noticeVersion?: string;
      };
      sentBodies.push(body);
      if (postAttempt === 1) {
        refreshWithNewVersion = true;
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "NOTICE_OUTDATED",
              message: "授权说明已更新，请重新确认",
              requestId: "00000000-0000-4000-8000-000000000409",
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          insights: {
            access: "free",
            brief: { state: "ready", content: { summary: "刷新后的简短日常参考摘要。" } },
          },
          notice: {
            enabled: true,
            provider: "DeepSeek",
            policyUrl: "https://www.deepseek.com/privacy",
            noticeVersion: "v2-test",
            payload: { goal: "lose", activityBand: "medium", changeBand: "large" },
            retentionText: "随演示数据清理",
            remainingAttempts: 2,
          },
        }),
      });
      return;
    }

    if (method === "GET" && refreshWithNewVersion) {
      const upstream = await route.fetch();
      const json = (await upstream.json()) as { notice?: { noticeVersion?: string } };
      if (json.notice) {
        json.notice.noticeVersion = "v2-test";
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(json),
      });
      return;
    }

    await route.continue();
  });

  await briefCta.click();
  const modal = page.getByTestId("ai-consent-modal");
  await expect(modal).toBeVisible();
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  // 弹窗内可见刷新提示，且因 noticeVersion 变更需重新勾选
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("ai-consent-feedback")).toContainText("授权说明已更新");
  await expect(modal.getByRole("checkbox")).not.toBeChecked();

  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "同意并生成" }).click();

  await expect(page.getByTestId("ai-brief-card")).toBeVisible({ timeout: 15_000 });
  expect(sentBodies).toHaveLength(2);
  expect(sentBodies[0].tier).toBe("brief");
  expect(sentBodies[1]).toMatchObject({ tier: "brief", noticeVersion: "v2-test" });

  // 2. 免费弹窗打开期间另一标签页解锁完整报告 -> 绝不静默以 detailed 发起 POST
  await context.close();
  const context2 = await browser.newContext();
  const page2 = await context2.newPage();
  await fillAndSubmitGoldenQuiz(page2);
  const briefCta2 = page2.getByRole("button", { name: "获取免费 AI 解读" });
  await expect(briefCta2).toBeVisible({ timeout: 15_000 });

  const detailedPosts: string[] = [];
  page2.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/report/insights" && req.method() === "POST") {
      detailedPosts.push(req.postData() ?? "");
    }
  });

  await briefCta2.click();
  const modal2 = page2.getByTestId("ai-consent-modal");
  await expect(modal2).toBeVisible();
  await modal2.getByRole("checkbox").check();

  const payTab = await context2.newPage();
  await payTab.goto("/report");
  await unlockViaCheckout(payTab);

  await page2.bringToFront();
  await page2.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await expect(page2.getByTestId("full-daily-kcal-value")).toHaveText("2395", { timeout: 15_000 });
  await expect(modal2).toHaveCount(0);
  expect(detailedPosts).toHaveLength(0);

  await context2.close();
});

test("核对页授权后生成一次，刷新保存结果且不可重放令牌", async ({ page }) => {
  let posts = 0;
  let requestBody: unknown;
  page.on("request", request => {
    if (request.url().endsWith("/api/report/insights") && request.method() === "POST") {
      posts += 1;
      requestBody = request.postDataJSON();
    }
  });
  await fillAndSubmitGoldenQuiz(page, undefined, true);
  await expect(page.getByTestId("ai-brief-card")).toBeVisible();
  expect(requestBody).toMatchObject({ tier: "brief", consent: true, briefGrant: expect.any(String) });
  await page.reload();
  await expect(page.getByTestId("ai-brief-card")).toBeVisible();
  expect(posts).toBe(1);
  const replay = await page.request.post("/api/report/insights", {
    data: requestBody, headers: { Origin: new URL(page.url()).origin },
  });
  expect(replay.status()).toBe(409);
});
