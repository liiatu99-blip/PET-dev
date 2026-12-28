import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { button, capture, expect, input, link, login, test } from "./support";
import { shanghaiTime } from "../../src/lib/care/plan";

async function openGuest(page: Page, guest: { email: string; password: string }) {
  await page.goto("/login");
  await input(page, "email").fill(guest.email);
  await input(page, "password").fill(guest.password);
  await button(page, "登录").click();
  await expect(page.locator("h1")).toHaveText("创建家庭");
  await button(page, "加入家庭").click();
  await expect(input(page, "name")).toHaveCount(0);
  await expect(input(page, "channel")).toHaveCount(0);
  await capture(page, "family-join");
}

test("两人加入和移除，面对同一顿饭只有一条有效记录", async ({ page, browser, family, baseURL }) => {
  const owner = await family();
  const guest = await family(true);
  const ctx = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 },
    locale: "zh-CN", timezoneId: "America/Los_Angeles", isMobile: true, hasTouch: true });
  const second = await ctx.newPage();
  const issues: string[] = [];
  for (const screen of [page, second]) {
    screen.on("pageerror", (error) => issues.push(error.message));
  }
  try {
    const { data: pet } = await owner.api.from("pet_units").insert({
      household_id: owner.home, unit_type: "individual", species: "猫", breed: "布偶猫", name: "年糕",
      private_medical_notes: "家人的过敏备注",
    }).select("id").single();
    const { data: task } = await owner.api.from("care_templates").insert({
      household_id: owner.home, pet_unit_id: pet!.id, title: "早饭", field_type: "boolean",
    }).select("id,revision").single();
    await login(page, owner);
    await link(page, "我的").click();
    await button(page, "改称呼").click();
    await input(page, "alias").fill("阿南");
    await button(page, "保存称呼").click();
    await expect(page.locator(".family-members")).toContainText("阿南");
    const issue = async () => {
      await button(page, "邀请家人").click();
      await button(page, "生成家庭邀请码").click();
      const code = await page.locator("output").innerText();
      expect(code).toHaveLength(24);
      await button(page, "关闭").click();
      return code;
    };
    const revoked = await issue();
    await button(page, "撤销邀请").click();
    await button(page, "确认撤销邀请").click();
    const code = await issue();
    await openGuest(second, guest);
    await input(second, "code").fill(revoked);
    await button(second, "查看邀请").click();
    await expect(second.locator(".form-error")).toContainText("邀请码无效");
    await input(second, "code").fill(code);
    await button(second, "查看邀请").click();
    await expect(second.locator(".join-preview")).toContainText("年糕一家");
    await expect(second.locator("main")).not.toContainText("家人的过敏备注");
    expect((await guest.api.from("pet_units").select("id").eq("id", pet!.id)).data).toEqual([]);
    await input(second, "alias").fill("小夏");
    await capture(second, "join");
    await button(second, "确认加入家庭").click();
    await expect(button(second, "完成早饭")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(".family-members")).toContainText("小夏");
    await expect(button(page, "邀请家人")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, "family-members");
    await link(page, "照护").click();
    await expect(button(page, "完成早饭")).toBeVisible();
    const endpoint = "/api/pets/" + pet!.id + "/care";
    const form = { template: task!.id, revision: task!.revision, day: shanghaiTime(new Date()).day,
      kind: "boolean", action: "add", request: randomUUID() };
    const responses = await Promise.all([page, second].map((screen) => screen.request.post(endpoint,
      { form: { ...form, request: randomUUID() } })));
    expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
    const winner = responses[0].status() === 200 ? "阿南" : "小夏";
    const logs = await owner.api.from("care_logs").select("id, executor_name").eq("template_id", task!.id);
    expect(logs.data).toHaveLength(1);
    expect(logs.data![0].executor_name).toBe(winner);
    for (const screen of [page, second]) {
      await screen.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(screen.locator(".care-entries")).toContainText(winner);
      await expect(button(screen, "完成早饭")).toHaveCount(0);
    }
    await capture(second, "checked");
    await link(page, "我的").click();
    await button(page, "移除小夏").click();
    await button(page, "确认移除").click();
    await expect(page.locator(".family-members")).not.toContainText("小夏");
    await second.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(second.locator("h1")).toHaveText("创建家庭");
    expect((await second.request.post(endpoint, { form })).status()).toBe(403);
    expect((await guest.api.from("care_logs").select("*").eq("pet_unit_id", pet!.id)).data).toEqual([]);
    expect((await guest.api.from("pet_units").select("private_medical_notes").eq("id", pet!.id)).data).toEqual([]);
    expect(issues).toEqual([]);
  } finally {
    await ctx.close();
  }
});
