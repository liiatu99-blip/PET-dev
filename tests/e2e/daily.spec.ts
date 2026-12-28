import { randomUUID } from "node:crypto";
import { button, capture, expect, input, link, login, test } from "./support";
import { dayOfWeek, shanghaiTime } from "../../src/lib/care/plan";

test("首页按档案和星期生成清单，三种记录、更正撤销、补记与趋势互通", async ({ page, family }) => {
  const issues: string[] = [];
  page.on("pageerror", (err) => issues.push(err.message));
  page.on("console", (msg) => { if (msg.type() === "error" || msg.type() === "warning") issues.push(msg.text()); });
  const account = await family();
  const { api, home, uid } = account;
  expect((await api.rpc("change_member", { p_home: home, p_member: uid, p_action: "rename", p_name: "小夏" })).error).toBeNull();
  const { data: units, error } = await api.from("pet_units").insert([
    { household_id: home, name: "年糕", unit_type: "individual", species: "犬", breed: "柯基犬" },
    { household_id: home, name: "栗子", unit_type: "individual", species: "猫", breed: "布偶猫" },
    { household_id: home, name: "灯鱼群", unit_type: "group", species: "水族" },
    { household_id: home, name: "草缸", unit_type: "habitat", species: "水族" },
  ]).select("id, name");
  expect(error).toBeNull();
  const id = (name: string) => units!.find((unit) => unit.name === name)!.id;
  const base = { household_id: home, pet_unit_id: id("年糕") };
  const { day } = shanghaiTime(new Date());
  const weekday = dayOfWeek(day);
  expect((await api.from("care_templates").insert([
    { ...base, title: "早上喂粮", field_type: "number", unit_label: "克", planned_time: "08:00" },
    { ...base, title: "更换饮水", planned_time: "09:00" },
    { ...base, title: "外出遛弯", field_type: "number", unit_label: "分钟", planned_time: "18:30" },
    { ...base, title: "晚上喂粮", field_type: "number", unit_label: "克", planned_time: "19:30" },
    { ...base, title: "食欲观察", field_type: "text", schedule_cron: "custom" },
    { ...base, title: "洗澡", schedule_cron: "weekly", weekday: weekday % 7 + 1 },
    { ...base, title: "停用的任务", is_active: false },
    { ...base, pet_unit_id: id("灯鱼群"), title: "喂食" },
    { ...base, pet_unit_id: id("草缸"), title: "换水", field_type: "number", schedule_cron: "weekly", weekday, unit_label: "升" },
    { ...base, pet_unit_id: id("栗子"), title: "铲屎", planned_time: "00:00" },
    { ...base, pet_unit_id: id("栗子"), title: "梳毛", schedule_cron: "weekly" },
  ], { defaultToNull: false })).error).toBeNull();
  await login(page, account);
  await page.locator(".pet-card").filter({ hasText: "年糕" }).click();
  await expect(page.locator("h1")).toHaveText("年糕");
  await link(page, "照护").click();
  await expect(page).toHaveTitle("照护 · PET");
  await expect(button(page, "年糕")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 4");
  await expect(page.locator("main")).not.toContainText(/洗澡|停用的任务|铲屎|换水$/);
  await button(page, "全家").click();
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 7");
  await expect(button(page, "记录草缸的换水")).toBeVisible();
  await expect(page.getByText("梳毛还没选星期，去设置")).toBeVisible();
  await button(page, "栗子").click();
  await button(page, "照护提醒").click();
  await page.getByRole("switch", { name: "开启首页提醒" }).click();
  const time = shanghaiTime(new Date()).time;
  await input(page, "start").fill(time >= "12:00" ? "01:00" : "14:00");
  await input(page, "end").fill(time >= "12:00" ? "02:00" : "15:00");
  await button(page, "保存设置").click();
  await expect(page.locator(".care-prompt")).toContainText("铲屎");
  await button(page, "15 分钟后提醒").click();
  if (time >= "08:00") await expect(page.locator(".care-prompt")).toContainText("年糕 · 早上喂粮");
  else await expect(page.locator(".care-prompt")).toHaveCount(0);
  await button(page, "年糕").click();
  await expect(button(page, "年糕")).toHaveAttribute("aria-pressed", "true");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(button(page, "年糕")).toHaveAttribute("aria-pressed", "true");
  await capture(page, "start-care");
  await button(page, "记录早上喂粮").click();
  await input(page, "value").fill("0");
  await capture(page, "meal-sheet");
  await button(page, "保存记录").click();
  const list = page.locator(".care-entries");
  await expect(list).toContainText("0 克");
  await expect(list).toContainText("小夏");
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 4");
  await expect(page.locator(".care-latest")).toContainText("0 克");
  await list.getByText("更正").click();
  await input(page, "value").fill("85.5");
  await button(page, "保存更正").click();
  await expect(list).toContainText("85.5 克");
  await button(page, "完成更换饮水").click();
  await expect(page.locator(".care-count")).toHaveText("已做 2 / 4");
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, "care");
  await page.setViewportSize({ width: 320, height: 660 });
  await capture(page, "care-small");
  await page.setViewportSize({ width: 1200, height: 920 });
  await capture(page, "care-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".care-latest").click();
  await expect(page).toHaveURL(/#today-records$/);
  await list.getByText("撤销").click();
  await button(page, "确认撤销").click();
  await expect(button(page, "完成更换饮水")).toBeVisible();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 4");
  for (const text of ["早餐吃得很香", "下午主动喝水了"]) {
    await button(page, "记录食欲观察").click();
    await input(page, "value").fill(text);
    await button(page, "保存记录").click();
    await expect(list).toContainText(text);
  }
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 4");
  await button(page, "补记").click();
  await input(page, "task").selectOption({ label: "年糕 · 早上喂粮" });
  const yesterday = shanghaiTime(new Date(Date.now() - 86400000)).day;
  await input(page, "day").fill(yesterday);
  await input(page, "time").fill("08:20");
  await input(page, "value").fill("80");
  await capture(page, "backfill");
  await button(page, "确认补记").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await list.getByText("早上喂粮").click();
  await expect(page.locator(".history")).toContainText("早餐吃得很香");
  await expect(page.locator(".history")).toContainText("原记录已更正");
  await expect(page.locator(".history")).toContainText("已撤销");
  await expect(page.locator(".history")).toContainText("补记");
  await expect(page.locator(".history")).toContainText("当时环境 · 未记录");
  await expect(page.locator(".recharts-line-dot")).toHaveCount(2);
  await capture(page, "daily-history");
  const row = page.locator(".history li").filter({ hasText: "早上喂粮 80 克" });
  await row.getByText("更正", { exact: true }).click();
  await input(page, "value").fill("75");
  await button(page, "保存更正").click();
  await expect(page.locator(".history")).toContainText("75 克");
  await expect(page.locator(".recharts-line-dot")).toHaveCount(2);
  expect(issues).toEqual([]);
});

test("网络丢失响应时保留内容，重试仅一条，跨家庭无法调用照护接口", async ({ page, family }) => {
  const a = await family();
  const b = await family();
  const { data: pet } = await a.api.from("pet_units").insert({
    household_id: a.home, unit_type: "individual", species: "兔子", name: "团团",
  }).select("id").single();
  const { data: task } = await a.api.from("care_templates").insert({
    household_id: a.home, pet_unit_id: pet!.id, title: "活动观察", field_type: "text", schedule_cron: "custom",
  }).select("id,revision").single();
  const path = "/api/pets/" + pet!.id + "/care";
  const form = { template: task!.id, revision: task!.revision, day: shanghaiTime(new Date()).day,
    request: randomUUID(), kind: "text", value: "测试", action: "add" };
  expect((await page.request.post(path, { form })).status()).toBe(401);
  await login(page, a);
  await link(page, "照护").click();
  await page.route("**" + path, async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort("failed");
  }, { times: 1 });
  await button(page, "记录活动观察").click();
  await input(page, "value").fill("蹦了两下");
  await button(page, "保存记录").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("连接失败");
  await expect(input(page, "value")).toHaveValue("蹦了两下");
  await button(page, "保存记录").click();
  await expect(page.locator(".care-entries li")).toHaveCount(1);
  expect((await a.api.from("care_logs").select("id").eq("pet_unit_id", pet!.id)).data).toHaveLength(1);
  await page.context().clearCookies();
  await login(page, b);
  expect((await page.request.post(path, { form })).status()).toBe(404);
  expect((await b.api.from("care_logs").select("id").eq("pet_unit_id", pet!.id)).data).toEqual([]);
});
