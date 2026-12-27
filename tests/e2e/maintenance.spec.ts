import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { shanghaiTime } from "../../src/lib/care/plan";
import { button, capture, expect, input, link, login, test } from "./support";

async function loseResponse(page: Page, path: string) {
  await page.route("**" + path, async (route) => {
    const result = await route.fetch();
    expect(result.status()).toBe(200);
    await route.abort("failed");
  }, { times: 1 });
}

test("弱网重试建档、初次称重和新增模板都只保存一次", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  await login(page, account);
  await link(page, "新建档案").click();
  await input(page, "name").fill("栗子");
  await button(page, "猫").click();
  await page.locator(".basic-info summary").click();
  await input(page, "weight").fill("4.36");
  await loseResponse(page, "/api/pets");
  await button(page, "保存").click();
  await expect(page.locator(".form-error[role=alert]")).toContainText("连接失败");
  await expect(input(page, "weight")).toHaveValue("4.36");
  await button(page, "保存").click();
  await link(page, "跳过").click();
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  expect.soft((await api.from("pet_units").select("id").eq("household_id", home)).data).toEqual([{ id }]);
  expect.soft((await api.from("care_logs").select("value_number").eq("household_id", home)).data).toEqual([{ value_number: 4.36 }]);
  await button(page, "新增模板").click();
  await input(page, "title").fill("换水");
  await loseResponse(page, `/api/pets/${id}/templates`);
  await button(page, "保存模板").click();
  await expect(page.locator(".form-error[role=alert]")).toContainText("连接失败");
  await button(page, "保存模板").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await api.from("care_templates").select("title").eq("pet_unit_id", id)).data).toEqual([{ title: "换水" }]);
});

test("切换生日和估龄、补选物种，不丢失填写中的体重和年龄", async ({ page, family }) => {
  await login(page, await family());
  await link(page, "新建档案").click();
  await page.locator(".basic-info summary").click();
  await input(page, "birth_date").fill("2024-06-17");
  await button(page, "估计年龄").click();
  await input(page, "age_years").fill("2");
  await button(page, "知道生日").click();
  expect.soft(await input(page, "birth_date").inputValue()).toBe("2024-06-17");
  await button(page, "估计年龄").click();
  expect.soft(await input(page, "age_years").inputValue()).toBe("2");
  await input(page, "weight_unit").selectOption("克");
  await input(page, "weight").fill("3870");
  await button(page, "猫").click();
  expect.soft(await input(page, "weight").inputValue()).toBe("3870");
  expect(await input(page, "weight_unit").inputValue()).toBe("克");
});

test("旧页面不能覆盖家人新填的私密备注和任务内容", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const pet = (await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", species: "猫", name: "芝麻",
  }).select("id").single()).data!;
  const task = (await api.from("care_templates").insert({
    household_id: home, pet_unit_id: pet.id, title: "换水",
  }).select("id").single()).data!;
  await login(page, account);
  await page.goto(`/pets/${pet.id}/edit`);
  await input(page, "name").fill("黑芝麻");
  expect((await api.from("pet_units").update({ private_medical_notes: "家人刚记下的备注" }).eq("id", pet.id)).error).toBeNull();
  const edit = page.waitForResponse(r => r.url().endsWith("/api/pets/" + pet.id) && r.request().method() === "PATCH");
  await button(page, "保存").click();
  expect.soft((await edit).status()).toBe(409);
  expect.soft((await api.from("pet_units").select("private_medical_notes").eq("id", pet.id).single()).data?.private_medical_notes)
    .toBe("家人刚记下的备注");
  await expect(page.locator(".form-toolbar .form-error")).toContainText("本次修改没有保存");
  await expect(input(page, "name")).toHaveValue("黑芝麻");
  await button(page, "重新载入档案").click();
  await expect(input(page, "medical")).toHaveValue("家人刚记下的备注");
  await link(page, "返回档案详情").click();
  await button(page, "编辑换水").click();
  await input(page, "title").fill("早上换水");
  expect((await api.from("care_templates").update({ title: "晚上换水" }).eq("id", task.id)).error).toBeNull();
  const update = page.waitForResponse(r => r.url().endsWith("/templates") && r.request().method() === "PATCH");
  await button(page, "保存模板").click();
  expect.soft((await update).status()).toBe(409);
  expect((await api.from("care_templates").select("title").eq("id", task.id).single()).data?.title).toBe("晚上换水");
  await button(page, "返回核对模板").click();
  await expect(button(page, "编辑晚上换水")).toBeVisible();
});

test("家人已记过时，在打开的表单里提示，按需记录仍可重复添加", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const pet = (await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", species: "犬", name: "年糕",
  }).select("id").single()).data!;
  const base = { household_id: home, pet_unit_id: pet.id, field_type: "number" as const, unit_label: "克" };
  const tasks = (await api.from("care_templates").insert([
    { ...base, title: "早上喂粮", schedule_cron: "daily" },
    { ...base, title: "加餐", schedule_cron: "custom" },
  ]).select("id,revision,title")).data!;
  const record = async (title: string) => {
    const task = tasks.find(t => t.title === title)!;
    expect((await api.rpc("save_care", {
      p_home: home, p_pet: pet.id, p_template: task.id, p_revision: task.revision, p_day: shanghaiTime(new Date()).day,
      p_request: randomUUID(), p_value: "68",
    })).error).toBeNull();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(".care-entries")).toContainText(title);
  };
  await login(page, account);
  await link(page, "照护").click();
  await button(page, "记录早上喂粮").click();
  await input(page, "value").fill("80");
  await record("早上喂粮");
  const dialog = page.getByRole("dialog");
  await capture(page, "family-sync");
  await expect(input(page, "value")).toHaveValue("80");
  await expect(button(page, "保存记录")).toHaveCount(0);
  await expect(dialog).toContainText("68 克");
  await button(page, "返回照护清单").click();
  await button(page, "记录加餐").click();
  await record("加餐");
  await expect(button(page, "保存记录")).toBeEnabled();
});

test("断网和重连保留草稿，停用后可以更正本人今天的记录", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const pet = (await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", species: "猫", name: "小满",
  }).select("id").single()).data!;
  const task = (await api.from("care_templates").insert({
    household_id: home, pet_unit_id: pet.id, title: "喂粮", field_type: "number", unit_label: "克",
  }).select("id").single()).data!;
  await login(page, account);
  await link(page, "照护").click();
  await button(page, "记录喂粮").click();
  await input(page, "value").fill("78");
  try {
    await page.context().setOffline(true);
    await expect(page.getByRole("dialog")).toContainText("网络暂时断开");
    await expect(button(page, "等待联网")).toBeDisabled();
    await capture(page, "disconnected");
    await expect(input(page, "value")).toHaveValue("78");
  } finally {
    await page.context().setOffline(false);
  }
  await button(page, "保存记录").click();
  await expect(page.locator(".care-entries")).toContainText("78 克");
  expect((await api.from("care_templates").update({ is_active: false }).eq("id", task.id)).error).toBeNull();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".care-clear")).toContainText("还没有照护安排");
  await button(page, "更正或撤销喂粮").click();
  await input(page, "value").fill("76");
  await button(page, "保存更正").click();
  await expect(page.locator(".care-entries")).toContainText("76 克");
  expect((await api.from("care_logs").select("value_number").eq("template_id", task.id).is("voided_at", null)).data)
    .toEqual([{ value_number: 76 }]);
});

test("320 像素小屏切换多宠、补记长任务，弹窗滚到底仍能关闭", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const name = "年糕和芝麻的蓝白相间的小伙伴";
  const title = "检查饮水机并更换过滤后的清水";
  const pet = (await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", species: "猫", name, breed: "英国短毛猫",
    created_at: "2024-05-12T08:00:00+08:00",
  }).select("id").single()).data!;
  const others = ["布丁", "小麦", "年糕", "芝麻", "汤圆", "小橘"];
  expect((await api.from("pet_units").insert(others.map((other) => ({
    household_id: home, unit_type: "individual" as const, species: "猫", name: other,
  })))).error).toBeNull();
  const base = { household_id: home, pet_unit_id: pet.id, field_type: "number" as const, unit_label: "克" };
  const task = (await api.from("care_templates").insert({ ...base, title, planned_time: "08:00" }).select("id,revision").single()).data!;
  const dinner = "晚上喂粮（湿粮和主食罐头）";
  expect((await api.from("care_templates").insert({ ...base, title: dinner, planned_time: "18:00" })).error).toBeNull();
  expect((await api.rpc("save_care", {
    p_home: home, p_pet: pet.id, p_template: task.id, p_revision: task.revision, p_day: shanghaiTime(new Date()).day,
    p_request: randomUUID(), p_value: "88.5",
  })).error).toBeNull();
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, account);
  await link(page, "照护").click();
  await button(page, "全家").click();
  await button(page, "查看下一组档案").click();
  await expect(button(page, name)).toBeInViewport({ ratio: 0.95 });
  await button(page, name).click();
  await expect(button(page, "全家")).toBeInViewport();
  await expect(page.locator(".care-focus")).toContainText(name);
  await expect(page.locator(".care-latest")).toContainText("88.5 克");
  await expect.poll(() => page.evaluate(() =>
    document.querySelector(".care-next .care-write")!.getBoundingClientRect().bottom <=
      document.querySelector("nav")!.getBoundingClientRect().top)).toBe(true);
  await capture(page, "small-family");
  await button(page, "补记").click();
  await input(page, "task").selectOption({ label: name + " · " + dinner });
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".care-choice > span")).toContainText(dinner);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await capture(page, "long-choice");
  await button(page, "关闭").click();
  await link(page, "管理照护模板").click();
  await button(page, "新增模板").click();
  await input(page, "field_type").selectOption("number");
  await input(page, "schedule_cron").selectOption("weekly");
  await button(page, "保存模板").scrollIntoViewIfNeeded();
  await expect(button(page, "关闭")).toBeInViewport({ ratio: 1 });
  await expect(button(page, "保存模板")).toBeInViewport();
  await capture(page, "scrolled-template");
});

test("切到另一户后，原页面提交的新档案不能写进当前家庭", async ({ page, family }) => {
  const a = await family();
  const b = await family();
  await login(page, a);
  await link(page, "新建档案").click();
  await input(page, "name").fill("小桃");
  await button(page, "猫").click();
  await input(page, "medical").fill("前一个家庭的私密备注");
  const other = await page.context().newPage();
  await page.context().clearCookies();
  await login(other, b);
  const send = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/api/pets"));
  await button(page, "保存").click();
  expect((await send).status()).toBe(409);
  expect((await b.api.from("pet_units").select("id").eq("household_id", b.home)).data).toEqual([]);
  await other.close();
});
