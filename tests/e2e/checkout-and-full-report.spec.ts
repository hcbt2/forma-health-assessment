import { expect, test, type Page } from "@playwright/test";

async function fillAndSubmitGoldenQuiz(page: Page) {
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

  await page.getByRole("button", { name: "跳过" }).click();
  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();

  await page.getByRole("button", { name: "确认提交并生成报告" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("summary-bmi-value")).toHaveText("26.12");
}

async function fillAndSubmitMaintainQuiz(page: Page) {
  await page.goto("/");
  const startBtn = page.getByRole("button", { name: "开始测评" });
  await expect(startBtn).toBeEnabled({ timeout: 15_000 });
  await startBtn.click();
  await expect(page).toHaveURL(/\/quiz$/, { timeout: 15_000 });

  await page.getByRole("radio", { name: /维持/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByRole("radio", { name: /女性/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("年龄").fill("30");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("身高").fill("165");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByLabel("当前体重").fill("58");
  await page.getByRole("button", { name: "保存并继续" }).click();

  // 维持目标预填当前体重并要求点击“确认并继续”
  await page.getByRole("button", { name: "确认并继续" }).click();

  await page.getByRole("textbox", { name: "每周运动天数" }).fill("2");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await page.getByRole("button", { name: "跳过" }).click();
  await page.getByRole("button", { name: "确认提交并生成报告" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
}

test("T21 权益弹窗与模拟收银台在取消、关闭、刷新与后退期间绝不发起 POST /pay", async ({ page }) => {
  test.setTimeout(60_000);
  await fillAndSubmitGoldenQuiz(page);

  let payRequests = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/pay" && req.method() === "POST") {
      payRequests += 1;
    }
  });

  const unlockBtn = page.getByRole("button", { name: "解锁完整报告" });
  await unlockBtn.click();

  const dialog = page.getByRole("dialog", { name: "解锁Forma 完整健康报告" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("立即解锁内容");
  await expect(dialog).toContainText("每日维持能量估算");
  await expect(dialog).toContainText("目标预测日期");
  await expect(dialog).toContainText("每周预测曲线");
  await expect(dialog).toContainText("另行授权后可生成");
  await expect(dialog).toContainText("AI 详细解读与首周行动");

  // 按 Esc 关闭弹窗并恢复焦点
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(unlockBtn).toBeFocused();

  // 再次打开并点击“暂不解锁”关闭
  await unlockBtn.click();
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: "暂不解锁" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(unlockBtn).toBeFocused();

  // 进入独立模拟收银台
  await unlockBtn.click();
  await page.getByRole("link", { name: "去模拟收银台" }).click();
  await expect(page).toHaveURL(/\/checkout$/, { timeout: 15_000 });

  await expect(page.getByRole("heading", { name: "模拟收银台" })).toBeVisible();
  await expect(page.getByText("Forma 完整健康报告")).toBeVisible();
  await expect(page.getByText("一次性解锁").first()).toBeVisible();
  await expect(page.getByText("¥19.90")).toBeVisible();
  await expect(page.getByText("¥0.00")).toBeVisible();
  await expect(page.getByText("仅供演示，不会扣款或自动续费")).toBeVisible();
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  // 刷新收银台仍不发 POST /pay
  await page.reload();
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  // 点击“取消并返回报告”返回免费报告
  await page.getByRole("link", { name: "取消并返回报告" }).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByRole("heading", { name: "你的健康测评摘要" })).toBeVisible();

  // 再次进入收银台并用浏览器后退
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
  await page.goBack();
  await expect(page).toHaveURL(/\/report$/);

  expect(payRequests).toBe(0);
});

test("T10 + T08-full + T22 完整断点恢复、双击防重、空对象支付与完整报告图表解锁", async ({ browser }) => {
  const context = await browser.newContext();
  const page1 = await context.newPage();

  // 首页 -> 填 3 步 -> 关闭页面重开恢复
  await page1.goto("/");
  await expect(page1.getByRole("button", { name: "开始测评" })).toBeEnabled({ timeout: 15_000 });
  await page1.getByRole("button", { name: "开始测评" }).click();
  await expect(page1).toHaveURL(/\/quiz$/, { timeout: 15_000 });

  await page1.getByRole("radio", { name: /减重/ }).click();
  await page1.getByRole("button", { name: "保存并继续" }).click();
  await page1.getByRole("radio", { name: /男性/ }).click();
  await page1.getByRole("button", { name: "保存并继续" }).click();
  await page1.getByLabel("年龄").fill("25");
  await page1.getByRole("button", { name: "保存并继续" }).click();
  await expect(page1.getByLabel("身高")).toBeVisible();

  await page1.close();

  // 同一浏览器新开页面继续测评
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "继续测评" })).toBeEnabled();
  await page.getByRole("button", { name: "继续测评" }).click();
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(page.getByLabel("身高")).toBeVisible();

  await page.getByLabel("身高").fill("175");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByLabel("当前体重").fill("80");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByLabel("目标体重").fill("65");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByRole("textbox", { name: "每周运动天数" }).fill("3");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByRole("button", { name: "跳过" }).click();
  await page.getByRole("button", { name: "确认提交并生成报告" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });

  // 免费报告 -> 权益弹窗 -> 收银台
  await page.getByRole("button", { name: "解锁完整报告" }).click();
  await page.getByRole("link", { name: "去模拟收银台" }).click();
  await expect(page).toHaveURL(/\/checkout$/, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  // 捕获 POST /pay 并略微延迟以验证快速双击防重与“正在确认…”/隐藏取消按钮
  const payBodies: string[] = [];
  let insightPostCalls = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.includes("/insights") && req.method() === "POST") {
      insightPostCalls += 1;
    }
  });

  await page.route("**/pay", async (route) => {
    payBodies.push(route.request().postData() ?? "");
    await new Promise((r) => setTimeout(r, 250));
    await route.continue();
  });

  const confirmBtn = page.getByRole("button", { name: "确认模拟支付" });
  await confirmBtn.dblclick();

  await expect(page.getByRole("button", { name: "正在确认…" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "取消并返回报告" })).toHaveCount(0);

  // 成功返回完整报告，显示一次成功提示，焦点移至解锁区
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("unlock-success-banner")).toHaveText("模拟支付成功，完整报告已解锁");
  await expect(page.getByTestId("full-report-section")).toBeFocused();

  expect(payBodies).toEqual(["{}"]);
  expect(insightPostCalls).toBe(0);

  // 验证完整报告内容与可交互趋势图
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  await expect(page.getByTestId("full-daily-kcal-card")).toContainText("维持当前体重的每日参考摄入估算");
  await expect(page.getByTestId("full-daily-kcal-card")).toContainText("并非减重热量处方");
  await expect(page.getByTestId("full-target-date-value")).toBeVisible();
  await expect(page.getByTestId("trend-chart-section")).toBeVisible();
  await expect(page.getByTestId("generic-first-week-habits")).toContainText("通用示例：首周记录习惯清单");

  // 键盘与按钮切换周节点
  const initialWeight = await page.getByTestId("trend-selected-weight").textContent();
  expect(initialWeight).toBe("80 kg");
  await page.getByRole("button", { name: "下一个周节点" }).click();
  await expect(page.getByTestId("trend-selected-weight")).toHaveText("79.5 kg");

  const chartRegion = page.getByRole("region", { name: /体重预测折线图/ });
  await chartRegion.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("trend-selected-weight")).toHaveText("79 kg");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("trend-selected-weight")).toHaveText("79.5 kg");

  // 刷新后仍为完整报告，且不重播成功提示
  await page.reload();
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  await expect(page.getByTestId("unlock-success-banner")).toHaveCount(0);

  await context.close();
});

test("T08-full 维持目标完整报告展示“已达到目标”与单点说明且不画折线", async ({ page }) => {
  await fillAndSubmitMaintainQuiz(page);
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });

  await expect(page.getByTestId("maintain-target-badge")).toHaveText("已达到目标");
  await expect(page.getByTestId("trend-chart-section")).toContainText("58 kg");
  await expect(page.locator(".recharts-line-curve")).toHaveCount(0);
});

test("T23-A ACTIVE 后报告拉取失败仅提供“重新加载报告”且不重发 POST /pay", async ({ page }) => {
  await fillAndSubmitGoldenQuiz(page);
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  let payCount = 0;
  let failNextReport = true;
  await page.route("**/pay", async (route) => {
    payCount += 1;
    await route.continue();
  });
  await page.route("**/api/report", async (route) => {
    if (payCount > 0 && failNextReport) {
      failNextReport = false;
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page.getByText("模拟支付已确认，报告暂未加载")).toBeVisible();
  await expect(page.getByRole("button", { name: "重新加载报告" })).toBeVisible();
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toHaveCount(0);

  await page.getByRole("button", { name: "重新加载报告" }).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  expect(payCount).toBe(1);
});

test("T23-B 支付响应丢失但服务端已激活时先核对报告并直接恢复，不重放支付", async ({ page }) => {
  await fillAndSubmitGoldenQuiz(page);
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  let payCount = 0;
  await page.route("**/pay", async (route) => {
    payCount += 1;
    await route.fetch();
    await route.abort("failed");
  });

  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  expect(payCount).toBe(1);
});

test("T23-C 支付未达服务端且首轮核对失败保留“重查状态”，重查为免费后允许手动再确认", async ({ page }) => {
  await fillAndSubmitGoldenQuiz(page);
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  let payAttempt = 0;
  let failFirstReconcile = true;
  await page.route("**/pay", async (route) => {
    payAttempt += 1;
    if (payAttempt === 1) {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.route("**/api/report", async (route) => {
    if (payAttempt === 1 && failFirstReconcile) {
      failFirstReconcile = false;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page.getByText("正在核对解锁状态")).toBeVisible();
  await expect(page.getByRole("button", { name: "重查状态" })).toBeVisible();
  expect(payAttempt).toBe(1);

  await page.getByRole("button", { name: "重查状态" }).click();
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
  expect(payAttempt).toBe(1);

  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  expect(payAttempt).toBe(2);
});

test("T23-D 模拟支付关闭（404）与只读/无权账号（403）状态提示准确", async ({ page }) => {
  await fillAndSubmitGoldenQuiz(page);
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

  await page.route("**/pay", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "PAY_DISABLED", message: "模拟支付暂未开放", requestId: "00000000-0000-4000-8000-000000000001" },
      }),
    }),
  );
  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page.getByText("模拟支付暂不可用")).toBeVisible();

  await page.unroute("**/pay");
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
  await page.route("**/pay", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "DEMO_READ_ONLY", message: "演示样本仅供查看", requestId: "00000000-0000-4000-8000-000000000002" },
      }),
    }),
  );
  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page.getByText("当前账号不可执行此操作")).toBeVisible();
});

test("T24 直达收银台四态、多标签页解锁同步与迟到免费响应不覆盖完整报告", async ({ browser }) => {
  // 1. 未登录直达 /checkout -> 回首页并展示会话失效提示
  {
    const guestContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    await guestPage.goto("/checkout");
    await expect(guestPage).toHaveURL(/\/$/);
    await expect(guestPage.getByTestId("session-expired-notice")).toBeVisible();
    await guestContext.close();
  }

  // 2. 草稿态直达 /checkout -> 回问卷
  {
    const draftContext = await browser.newContext();
    const draftPage = await draftContext.newPage();
    await draftPage.goto("/");
    await expect(draftPage.getByRole("button", { name: "开始测评" })).toBeEnabled();
    await draftPage.getByRole("button", { name: "开始测评" }).click();
    await expect(draftPage).toHaveURL(/\/quiz$/);
    await draftPage.goto("/checkout");
    await expect(draftPage).toHaveURL(/\/quiz$/);
    await draftContext.close();
  }

  // 3 & 4. 免费态多标签页解锁同步 + 已激活直达 /checkout（不重复弹成功提示）+ 迟到 free 响应不覆盖 full
  {
    const context = await browser.newContext();
    const tab1 = await context.newPage();
    await fillAndSubmitGoldenQuiz(tab1);
    await tab1.goto("/checkout");
    await expect(tab1.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();

    let tab1PayCount = 0;
    tab1.on("request", (req) => {
      if (new URL(req.url()).pathname === "/pay" && req.method() === "POST") {
        tab1PayCount += 1;
      }
    });

    // 标签页 2 完成支付
    const tab2 = await context.newPage();
    await tab2.goto("/checkout");
    await expect(tab2.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
    await tab2.getByRole("button", { name: "确认模拟支付" }).click();
    await expect(tab2).toHaveURL(/\/report$/, { timeout: 15_000 });
    await expect(tab2.getByTestId("full-daily-kcal-value")).toHaveText("2395");

    // 切回标签页 1 触发重新核验 -> 自动退出收银台回完整报告，且不发 POST /pay，不弹重复成功提示
    await tab1.bringToFront();
    await tab1.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(tab1).toHaveURL(/\/report$/);
    await expect(tab1.getByTestId("full-daily-kcal-value")).toHaveText("2395");
    await expect(tab1.getByTestId("unlock-success-banner")).toHaveCount(0);
    expect(tab1PayCount).toBe(0);

    // 已激活状态下直达 /checkout -> 直接回 /report，不弹成功提示
    await tab1.goto("/checkout");
    await expect(tab1).toHaveURL(/\/report$/);
    await expect(tab1.getByTestId("unlock-success-banner")).toHaveCount(0);

    // 迟到的旧免费响应不能覆盖已加载的完整报告
    let releaseStaleFree: (() => void) | null = null;
    let firstRequestIntercepted!: () => void;
    const firstInterceptPromise = new Promise<void>((resolve) => {
      firstRequestIntercepted = resolve;
    });
    let callIndex = 0;
    await tab1.route("**/api/report", async (route) => {
      callIndex += 1;
      if (callIndex === 1) {
        firstRequestIntercepted();
        await new Promise<void>((resolve) => {
          releaseStaleFree = resolve;
        });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            access: "free",
            summary: { bmi: 26.12, deltaKg: -15 },
            requiresPayment: true,
          }),
        });
        return;
      }
      await route.continue();
    });

    await tab1.reload();
    await firstInterceptPromise;
    // 触发较新的第二次请求（立即返回 full）
    await tab1.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await expect(tab1.getByTestId("full-daily-kcal-value")).toHaveText("2395");

    // 释放较早的迟到免费响应，断言界面仍保持完整报告不被覆盖
    if (releaseStaleFree) {
      (releaseStaleFree as () => void)();
    }
    await tab1.waitForTimeout(150);
    await expect(tab1.getByTestId("full-daily-kcal-value")).toHaveText("2395");
    await expect(tab1.getByRole("button", { name: "解锁完整报告" })).toHaveCount(0);

    await context.close();
  }
});

test("T11 375px 手机与 1440px 桌面在权益弹窗、收银台与完整报告图表均无横向溢出", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await fillAndSubmitGoldenQuiz(page);

  const checkNoOverflow = async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  };

  // 移动端：权益弹窗
  await page.getByRole("button", { name: "解锁完整报告" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkNoOverflow();

  // 移动端：模拟收银台
  await page.getByRole("link", { name: "去模拟收银台" }).click();
  await expect(page).toHaveURL(/\/checkout$/, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "确认模拟支付" })).toBeEnabled();
  await checkNoOverflow();

  // 移动端：完整报告与图表
  await page.getByRole("button", { name: "确认模拟支付" }).click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 15_000 });
  await expect(page.getByTestId("trend-chart-section")).toBeVisible();
  await checkNoOverflow();

  // 桌面端：完整报告与图表
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId("full-daily-kcal-value")).toHaveText("2395");
  await checkNoOverflow();

  await context.close();
});
