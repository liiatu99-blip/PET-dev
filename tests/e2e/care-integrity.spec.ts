import { randomUUID } from "node:crypto";
import { button, capture, expect, input, link, login, test } from "./support";
import { shanghaiTime } from "../../src/lib/care/plan";

test("加餐改成晚饭，首页和记录弹窗允许实际晚饭，撤销恢复待办", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const { data: pet } = await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", species: "猫", name: "栗子",
  }).select("id").single().throwOnError();
  const { data: task } = await api.from("care_templates").insert({
    household_id: home, pet_unit_id: pet.id, title: "加餐", field_type: "number", unit_label: "克", schedule_cron: "custom",
  }).select("id,revision").single().throwOnError();
  await api.rpc("save_care", { p_home: home, p_pet: pet.id, p_template: task.id, p_revision: task.revision,
    p_day: shanghaiTime(new Date()).day, p_request: randomUUID(), p_value: "10" }).throwOnError();
  await api.from("care_templates").update({ title: "晚饭", schedule_cron: "daily", planned_time: "18:00" })
    .eq("id", task.id).eq("revision", task.revision).throwOnError();
  await login(page, account);
  await link(page, "照护").click();
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 1");
  await expect(page.locator(".care-entries")).toContainText("加餐10 克");
  await capture(page, "snack-dinner");
  await button(page, "记录晚饭").click();
  await input(page, "value").fill("40");
  await button(page, "保存记录").click();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 1");
  await expect(page.locator(".care-entries li")).toHaveCount(2);
  await page.locator(".care-entries li").filter({ hasText: "晚饭" }).getByText("更正").click();
  await button(page, "撤销这条记录").click();
  await button(page, "确认撤销").click();
  await expect(button(page, "记录晚饭")).toBeVisible();
  await expect(page.locator(".care-entries li")).toHaveCount(1);
  await expect(page.locator(".care-entries")).toContainText("加餐10 克");
});

test("有自己的待办时也能看见其他宠物到点，单项推迟、重载、免打扰和通知入口", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const { data: units } = await api.from("pet_units").insert([
    { household_id: home, unit_type: "individual", species: "犬", name: "年糕" },
    { household_id: home, unit_type: "individual", species: "猫", name: "栗子" },
  ]).select("id,name").throwOnError();
  const cat = units.find((pet) => pet.name === "栗子")!.id;
  const dog = units.find((pet) => pet.name === "年糕")!.id;
  await api.from("care_templates").insert([
    { household_id: home, pet_unit_id: dog, title: "遛弯", planned_time: null },
    { household_id: home, pet_unit_id: cat, title: "早饭", planned_time: "00:00" },
    { household_id: home, pet_unit_id: cat, title: "换水", planned_time: "00:00" },
  ]).throwOnError();
  await login(page, account);
  await link(page, "照护").click();
  await button(page, "年糕").click();
  await expect(button(page, "完成遛弯")).toBeVisible();
  await expect(button(page, "其他伙伴有 2 项已到点，查看全家")).toBeVisible();
  await button(page, "照护提醒").click();
  await page.getByRole("switch", { name: "开启首页提醒" }).click();
  const late = shanghaiTime(new Date()).time >= "12:00";
  await input(page, "start").fill(late ? "01:00" : "14:00");
  await input(page, "end").fill(late ? "02:00" : "15:00");
  await button(page, "保存设置").click();
  const prompt = page.locator(".care-prompt");
  await expect(prompt).toContainText("全家有 2 项到点");
  await expect(prompt).toContainText("栗子");
  await capture(page, "family-due");
  await prompt.locator("summary").click();
  const deferred = prompt.locator("details .care-due-item");
  const delayed = (await deferred.textContent())!.includes("早饭") ? "早饭" : "换水";
  const shown = delayed === "早饭" ? "换水" : "早饭";
  await capture(page, "family-due-expanded");
  await deferred.getByRole("button", { name: "15 分钟后提醒" }).click();
  await expect(prompt).toContainText("全家有 1 项到点");
  await expect(prompt).toContainText(shown);
  await page.reload();
  await expect(prompt).toContainText(shown);
  await expect(prompt).not.toContainText(delayed);
  await page.setViewportSize({ width: 320, height: 640 });
  await capture(page, "family-snoozed");
  await button(page, "查看全家").click();
  await expect(button(page, "全家")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "完成栗子的" + delayed)).toBeVisible();
  await button(page, "年糕").click();
  await page.goto("/?view=family");
  await expect(button(page, "全家")).toHaveAttribute("aria-pressed", "true");
  await button(page, "年糕").click();
  await expect(button(page, "年糕")).toHaveAttribute("aria-pressed", "true");
  await button(page, "照护提醒").click();
  await input(page, "start").fill(late ? "10:00" : "22:00");
  await input(page, "end").fill(late ? "02:00" : "14:00");
  await button(page, "保存设置").click();
  await expect(prompt).toHaveCount(0);
  await expect(button(page, "完成遛弯")).toBeVisible();
});

test("首次建档拆早晚两餐，校验重复时间，每餐可单独完成", async ({ page, family }) => {
  const account = await family();
  await page.goto("/login");
  await input(page, "email").fill(account.email);
  await input(page, "password").fill(account.password);
  await button(page, "登录").click();
  await button(page, "猫").click();
  await input(page, "name").fill("栗子");
  await page.getByText("铲屎", { exact: false }).first().click();
  await button(page, "早晚两次").click();
  await page.getByLabel("早上喂粮时间").fill("07:15");
  await button(page, "早中晚三次").click();
  await expect(page.getByLabel("中午喂粮时间")).toBeVisible();
  await button(page, "早晚两次").click();
  await expect(page.getByLabel("早上喂粮时间")).toHaveValue("07:15");
  await expect(page.getByLabel("铲屎时间")).toBeDisabled();
  await page.getByLabel("晚上喂粮时间").fill("07:15");
  await button(page, "建档并查看今天").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("不同的时间");
  await page.getByLabel("晚上喂粮时间").fill("19:30");
  await page.getByLabel("晚上喂粮时间").blur();
  await page.evaluate(() => document.querySelector(".first-kind")?.scrollIntoView({ block: "start" }));
  await capture(page, "first-two-meals");
  await button(page, "建档并查看今天").click();
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 2");
  await expect(page.locator(".care-tasks")).toContainText("07:15");
  await expect(page.locator(".care-tasks")).toContainText("19:30");
  await button(page, "记录早上喂粮").click();
  await input(page, "value").fill("35");
  await button(page, "保存记录").click();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 2");
  await expect(button(page, "记录晚上喂粮")).toBeVisible();
  await expect(page.locator(".care-entries")).toContainText("早上喂粮");
  await capture(page, "breakfast-done");
});
