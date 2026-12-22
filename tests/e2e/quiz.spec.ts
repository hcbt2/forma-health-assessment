import { expect, test, type Page } from "@playwright/test";

async function startFreshQuiz(page: Page) {
  await page.goto("/");
  const startButton = page.getByRole("button", { name: "开始测评" });
  await expect(startButton).toBeVisible();
  await startButton.click();
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(page.getByRole("heading", { name: "你的核心目标是什么？" })).toBeVisible();
}

async function fillSteps1To7(
  page: Page,
  values = {
    goal: "减重",
    sex: "男性",
    age: "25",
    heightCm: "175",
    weightKg: "80",
    targetWeightKg: "65",
    workoutsPerWeek: "3",
  },
) {
  // Step 1: goal
  await page.getByRole("radio", { name: new RegExp(values.goal) }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();

  // Step 2: sex (with formula constant explanation)
  await expect(page.getByText(/用于估算静息能量/)).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(values.sex) }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你今年几岁？" })).toBeVisible();

  // Step 3: age
  const ageInput = page.getByLabel("年龄");
  await expect(ageInput).toHaveAttribute("inputmode", "numeric");
  await ageInput.fill(values.age);
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你的身高是多少？" })).toBeVisible();

  // Step 4: height
  const heightInput = page.getByLabel("身高");
  await expect(heightInput).toHaveAttribute("inputmode", "numeric");
  await heightInput.fill(values.heightCm);
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你目前的体重是多少？" })).toBeVisible();

  // Step 5: weight
  const weightInput = page.getByLabel("当前体重");
  await expect(weightInput).toHaveAttribute("inputmode", "decimal");
  await weightInput.fill(values.weightKg);
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你的目标体重是多少？" })).toBeVisible();

  // Step 6: targetWeightKg
  const targetInput = page.getByLabel("目标体重");
  await expect(targetInput).toHaveAttribute("inputmode", "decimal");
  await targetInput.fill(values.targetWeightKg);
  await page.getByRole("button", { name: /保存并继续|确认并继续/ }).click();
  await expect(page.getByRole("heading", { name: "你每周大概运动几天？" })).toBeVisible();

  // Verify contextual target summary banner after step 6
  await expect(page.getByTestId("target-summary-banner")).toContainText(
    `你的目标是从 ${values.weightKg} kg 到 ${values.targetWeightKg} kg`,
  );

  // Step 7: workoutsPerWeek
  const workoutsInput = page.getByRole("textbox", { name: "每周运动天数" });
  await expect(workoutsInput).toHaveAttribute("inputmode", "numeric");
  await workoutsInput.fill(values.workoutsPerWeek);
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "补充两项可选偏好" })).toBeVisible();
}

test("完成前 7 步并跳过偏好到达核对页，关闭重开直接恢复核对页", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await startFreshQuiz(page);
  await fillSteps1To7(page);

  // Step 8: 跳过发送 {}
  const skipRequest = page.waitForRequest(
    (req) => req.url().endsWith("/api/assessment") && req.method() === "PATCH",
  );
  await page.getByRole("button", { name: "跳过" }).click();
  const req = await skipRequest;
  expect(JSON.parse(req.postData() ?? "{}")).toMatchObject({ step: 8, value: {} });

  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
  await expect(page.getByText(/提交后无法修改/)).toBeVisible();
  await expect(page.getByText("已跳过")).toBeVisible();

  // 关闭页面后在同一浏览器上下文重开 /quiz，直接恢复到核对页
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/quiz");
  await expect(reopened.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
  await expect(reopened.getByText("65 kg")).toBeVisible();
  await expect(reopened.getByText("已跳过")).toBeVisible();
  await context.close();
});

test("填完前 3 步关闭重开，准确恢复到第 4 步", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await startFreshQuiz(page);
  await page.getByRole("radio", { name: /减重/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();

  await page.getByRole("radio", { name: /女性/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你今年几岁？" })).toBeVisible();

  await page.getByLabel("年龄").fill("30");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "你的身高是多少？" })).toBeVisible();

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/quiz");
  await expect(reopened.getByRole("heading", { name: "你的身高是多少？" })).toBeVisible();
  await expect(reopened.getByText("必填第 4 / 7 步")).toBeVisible();
  await context.close();
});

test("T11：保存响应丢失但服务端已落库时自动重读恢复；未落库时保留输入并支持重试", async ({ page }) => {
  await startFreshQuiz(page);

  // 场景 A：Step 1 请求到达服务端并落库，但响应在返回浏览器前丢失
  let dropResponseOnce = true;
  await page.route("**/api/assessment", async (route) => {
    if (route.request().method() === "PATCH" && dropResponseOnce) {
      dropResponseOnce = false;
      // 转发到真实服务端让其落库，再对浏览器模拟网络中断
      const serverRes = await route.fetch();
      expect(serverRes.status()).toBe(200);
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("radio", { name: /减重/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  // 前端应先 GET /api/assessment 核对并自动推进到第 2 步
  await expect(page.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();
  await expect(page.getByTestId("save-status")).toContainText("已保存");

  // 场景 B：Step 2 请求在到达服务端前断网，前端应留在第 2 步并显示“保存失败，点击重试”
  let failBeforeServerOnce = true;
  await page.route("**/api/assessment", async (route) => {
    if (route.request().method() === "PATCH" && failBeforeServerOnce) {
      failBeforeServerOnce = false;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("radio", { name: /男性/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();

  await expect(page.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();
  const retrySaveBtn = page.getByRole("button", { name: "保存失败，点击重试" });
  await expect(retrySaveBtn).toBeVisible();
  await retrySaveBtn.click();

  await expect(page.getByRole("heading", { name: "你今年几岁？" })).toBeVisible();
});

test("回改目标方向导致原目标体重失效：自动清空并要求重填，重填后跳过已有效的第 7 步", async ({ page }) => {
  await startFreshQuiz(page);
  await fillSteps1To7(page);

  // 第 8 步选择偏好后进入核对页
  await page.getByRole("button", { name: "居家" }).click();
  await page.getByRole("button", { name: "时间不足" }).click();
  await page.getByRole("button", { name: "保存偏好并核对" }).click();
  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
  await expect(page.getByText("场景：居家 · 困难：时间不足")).toBeVisible();

  // 从核对页修改目标为“增重” -> 服务端清空 targetWeightKg（保留 workoutsPerWeek = 3），前端跳到第 6 步
  await page.getByRole("button", { name: "修改测评目标" }).click();
  await expect(page.getByRole("heading", { name: "你的核心目标是什么？" })).toBeVisible();
  await page.getByRole("radio", { name: /增重/ }).click();
  await page.getByRole("button", { name: /保存修改|保存并继续/ }).click();

  await expect(page.getByRole("heading", { name: "你的目标体重是多少？" })).toBeVisible();
  await expect(page.getByText(/原来的目标体重已自动清空/)).toBeVisible();

  // 输入非法目标（低于当前体重 80 kg）-> 报错并关联输入框，保留原输入
  const targetInput = page.getByLabel("目标体重");
  await targetInput.fill("75");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(targetInput).toHaveAttribute("aria-invalid", "true");
  await expect(targetInput).toHaveValue("75");
  await expect(page.getByRole("alert").filter({ hasText: "增重目标须高于当前体重" })).toBeVisible();

  // 输入合法增重目标 90 kg -> 保存后跳过已有效的第 7 步与第 8 步，直接回到核对页
  await targetInput.fill("90");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await expect(page.getByRole("heading", { name: "核对你的测评信息" })).toBeVisible();
  await expect(page.getByText("增重", { exact: true })).toBeVisible();
  await expect(page.getByText("90 kg")).toBeVisible();
  await expect(page.getByText("3 天/周")).toBeVisible();
});

test("维持目标在第 6 步预填当前体重并要求确认", async ({ page }) => {
  await startFreshQuiz(page);
  await page.getByRole("radio", { name: /维持体重/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByRole("radio", { name: /女性/ }).click();
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByLabel("年龄").fill("28");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByLabel("身高").fill("165");
  await page.getByRole("button", { name: "保存并继续" }).click();
  await page.getByLabel("当前体重").fill("58.5");
  await page.getByRole("button", { name: "保存并继续" }).click();

  await expect(page.getByRole("heading", { name: "你的目标体重是多少？" })).toBeVisible();
  const targetInput = page.getByLabel("目标体重");
  await expect(targetInput).toHaveValue("58.5");
  await page.getByRole("button", { name: "确认并继续" }).click();
  await expect(page.getByRole("heading", { name: "你每周大概运动几天？" })).toBeVisible();
});

test("路由守卫：无会话回首页，已提交去报告，网络错误提供重试", async ({ browser }) => {
  // 1. 无会话直接访问 /quiz -> 跳转首页
  const anonContext = await browser.newContext();
  const anonPage = await anonContext.newPage();
  await anonPage.goto("/quiz");
  await expect(anonPage).toHaveURL(/\/$/);
  await anonContext.close();

  // 2. 已提交访问 /quiz -> 跳转 /report
  const submittedContext = await browser.newContext();
  const submittedPage = await submittedContext.newPage();
  await submittedPage.route("**/api/assessment", async (route) => {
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
  await submittedPage.route("**/api/report", async (route) => {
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
  await submittedPage.goto("/quiz");
  await expect(submittedPage).toHaveURL(/\/report$/);
  await submittedContext.close();

  // 3. 初始加载网络失败 -> 显示重试，不回首页
  const errContext = await browser.newContext();
  const errPage = await errContext.newPage();
  let failOnce = true;
  await errPage.route("**/api/assessment", async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });
  await errPage.goto("/quiz");
  await expect(errPage.getByRole("alert").filter({ hasText: "暂时无法加载测评进度" })).toBeVisible();
  await expect(errPage.getByRole("button", { name: "重新加载" })).toBeVisible();
  await errContext.close();
});

for (const viewport of [
  { name: "375px 手机", width: 375, height: 812 },
  { name: "1440px 桌面", width: 1440, height: 900 },
]) {
  test(`布局与无障碍核验：${viewport.name} 无横向滚动、触控高度与焦点迁移`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();
    await startFreshQuiz(page);

    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow).toBe(true);

    const firstOption = page.getByRole("radio", { name: /减重/ });
    expect((await firstOption.boundingBox())?.height).toBeGreaterThanOrEqual(48);

    const submitBtn = page.getByRole("button", { name: "保存并继续" });
    expect((await submitBtn.boundingBox())?.height).toBeGreaterThanOrEqual(48);

    await firstOption.click();
    await submitBtn.click();

    // 切换后焦点移至新步骤标题
    const step2Heading = page.getByRole("heading", { name: "你的生理性别是？" });
    await expect(step2Heading).toBeVisible();
    await expect(step2Heading).toBeFocused();

    await context.close();
  });
}

test("并发标签页更新后手动重试保存不覆盖最新答案，而是同步并提示核对", async ({ browser }) => {
  const context = await browser.newContext();
  const tab1 = await context.newPage();
  await startFreshQuiz(tab1);

  // Tab 1 完成第 1 步，来到第 2 步（生理性别）
  await tab1.getByRole("radio", { name: /减重/ }).click();
  await tab1.getByRole("button", { name: "保存并继续" }).click();
  await expect(tab1.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();

  // 模拟 Tab 1 提交“男性”时断网，出现“保存失败，点击重试”
  let failOnce = true;
  await tab1.route("**/api/assessment", async (route) => {
    if (route.request().method() === "PATCH" && failOnce) {
      failOnce = false;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await tab1.getByRole("radio", { name: /男性/ }).click();
  await tab1.getByRole("button", { name: "保存并继续" }).click();
  const retryBtn = tab1.getByRole("button", { name: "保存失败，点击重试" });
  await expect(retryBtn).toBeVisible();

  // Tab 2 在同一会话下保存第 2 步为“女性”，推进服务端版本与进度
  const tab2 = await context.newPage();
  await tab2.goto("/quiz");
  await expect(tab2.getByRole("heading", { name: "你的生理性别是？" })).toBeVisible();
  await tab2.getByRole("radio", { name: /女性/ }).click();
  await tab2.getByRole("button", { name: "保存并继续" }).click();
  await expect(tab2.getByRole("heading", { name: "你今年几岁？" })).toBeVisible();

  // 回到 Tab 1 点击重试：应检测到服务端版本变化并中止 PATCH，绝不覆盖 Tab 2 的“女性”
  let retryPatchCount = 0;
  tab1.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/assessment" && req.method() === "PATCH") {
      retryPatchCount += 1;
    }
  });

  await tab1.bringToFront();
  await retryBtn.click();

  await expect(tab1.getByText(/检测到进度已在其他页面更新/)).toBeVisible();
  await expect(tab1.getByRole("heading", { name: "你今年几岁？" })).toBeVisible();
  expect(retryPatchCount).toBe(0);

  // 确认服务端保存的性别仍为 female（未被 Tab 1 覆盖）
  const serverProgress = await tab1.evaluate(async () => {
    const res = await fetch("/api/assessment", { cache: "no-store" });
    return (await res.json()) as { answers?: { sex?: string } };
  });
  expect(serverProgress.answers?.sex).toBe("female");

  await context.close();
});
