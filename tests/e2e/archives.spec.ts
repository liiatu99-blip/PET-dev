import { localDatabase } from "../local-db";
import { addTemplate, button, capture, createUnit, expect, input, link, login, test } from "./support";

test("家庭建档、模板增改、换缸和跨环境的数值历史", async ({ page, family }) => {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (msg) => { if (["error", "warning"].includes(msg.type())) {
      const path = msg.location().url.split("?")[0].replace(/[a-f0-9-]{24,}/gi, "id");
      issues.push(msg.text() + " " + path);
    } });
  const user = await family();
  const { api, home, uid } = user;
  await login(page, user);
  await expect(page.getByText("为家里的宠物建档")).toBeVisible();
  await capture(page, "empty");
  await link(page, "新建环境档案").click();
  await expect(button(page, "环境")).toHaveAttribute("aria-pressed", "true");
  await expect(input(page, "current_habitat_id")).toHaveCount(0);
  await link(page, "返回档案列表").click();
  const old = await createUnit(page, "环境", "旧鱼缸", "水族");
  await link(page, "跳过").click();
  await link(page, "全部档案").click();
  const next = await createUnit(page, "环境", "新鱼缸", "水族");
  await link(page, "跳过").click();
  await link(page, "全部档案").click();
  const fish = await createUnit(page, "群体", "灯鱼群", "水族", old);
  await expect(page.getByText("周六换水")).toBeVisible();
  await capture(page, "setup");
  await page.getByRole("checkbox", { name: /周六换水/ }).uncheck();
  await button(page, "一键添加常用照护模板").click();
  await expect(button(page, "编辑喂食")).toBeVisible();
  await expect(page.locator(".template-rows li")).toHaveCount(1);
  await link(page, "全部档案").click();
  const cake = await createUnit(page, "个体", "年糕", "犬");
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  await link(page, "跳过").click();
  await expect(page.locator(".template-rows li")).toHaveCount(0);
  await link(page, "全部档案").click();
  const list = page.locator(".pet-card");
  await expect(list).toHaveCount(4);
  await expect(list.filter({ hasText: "旧鱼缸" }).filter({ hasText: "环境" })).toContainText("1 个成员");
  for (const [type, count] of [["个体", 1], ["群体", 1], ["环境", 2], ["全部", 4]] as const) {
    await link(page, type).click();
    await expect(list).toHaveCount(count);
    await expect(link(page, type)).toHaveAttribute("aria-current", "page");
  }
  await list.filter({ hasText: "灯鱼群" }).click();
  await expect(page.locator("h1")).toHaveText("灯鱼群");
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key),
    `paw:lastViewedPetId:${uid}:${home}`)).toBe(fish);
  await link(page, "历史记录").click();
  await expect(page.getByText("这里还没有历史记录。")).toBeVisible();
  await capture(page, "empty-history");
  await link(page, "照护模板").click();

  await addTemplate(page, "换水", "number", "毫升", "daily");
  await button(page, "编辑换水").click();
  await input(page, "title").fill("换水量");
  await input(page, "unit_label").fill("升");
  await input(page, "schedule_cron").selectOption("weekly");
  await input(page, "weekday").selectOption("6");
  await capture(page, "template-editor");
  await button(page, "保存模板").click();
  await expect(page.getByText("数值记录 · 升 · 每周六")).toBeVisible();
  const toggle = (name: string) => page.getByRole("switch", { name, exact: true });
  await toggle("停用换水量").click();
  await expect(toggle("启用换水量")).toHaveAttribute("aria-checked", "false");
  await toggle("启用换水量").click();
  await expect(toggle("停用换水量")).toHaveAttribute("aria-checked", "true");
  await addTemplate(page, "清洁", "boolean");
  await button(page, "编辑清洁").click();
  await input(page, "title").fill("清洗滤材");
  await input(page, "schedule_cron").selectOption("custom");
  await button(page, "保存模板").click();
  await expect(page.getByText("打卡完成 · 按需")).toBeVisible();
  await toggle("停用清洗滤材").click();
  await expect(toggle("启用清洗滤材")).toHaveAttribute("aria-checked", "false");
  await addTemplate(page, "状态观察", "text", "", "custom");
  await addTemplate(page, "喂粮量", "number", "克");
  await page.reload();
  await expect(toggle("启用清洗滤材")).toHaveAttribute("aria-checked", "false");

  const { data: templates, error } = await api.from("care_templates").select("*").eq("pet_unit_id", fish);
  expect(error).toBeNull();
  const byName = (name: string) => templates!.find((t) => t.title === name)!;
  expect(byName("换水量")).toMatchObject({ field_type: "number", is_active: true, schedule_cron: "weekly", unit_label: "升" });
  expect(byName("清洗滤材")).toMatchObject({ field_type: "boolean", is_active: false, schedule_cron: "custom", unit_label: null });
  const seed = (days: number, name: string, value: number, snapshot: string) => {
    const at = new Date(Date.now() - days * 86400000).toISOString();
    return { household_id: home, pet_unit_id: fish, habitat_snapshot_id: snapshot,
      template_id: byName(name).id, executor_user_id: uid, executor_name: "小夏",
      task_date: at.slice(0, 10), created_at: at, value_number: value };
  };
  // 这些样例在建档前发生，模拟旧版已保存的历史。普通用户不得自行提供快照。
  const insertLegacy = async (rows: ReturnType<typeof seed>[]) => {
    const db = localDatabase();
    await db.connect();
    try {
      for (const row of rows) {
        await db.query(`INSERT INTO public.care_logs(household_id,pet_unit_id,habitat_snapshot_id,
          template_id,executor_user_id,executor_name,task_date,created_at,value_number)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, Object.values(row));
      }
    } finally { await db.end(); }
  };
  await insertLegacy([
    seed(21, "喂粮量", 0.4, old), seed(14, "喂粮量", 0.6, old), seed(7, "喂粮量", 0.5, old),
    seed(10, "换水量", 12, old), seed(16, "换水量", 8, old),
  ]);
  await link(page, "环境迁移").click();
  await expect(page.locator(".current-habitat")).toHaveText("旧鱼缸");
  await button(page, "迁移到新环境 / 换缸").click();
  await input(page, "to_habitat_id").selectOption(next);
  const note = "大缸爆藻，临时转入隔离缸";
  await input(page, "note").fill(note);
  await capture(page, "move-form");
  await button(page, "确认迁移").click();
  await expect(page.locator(".current-habitat")).toHaveText("新鱼缸");
  await expect(page.locator(".transfers li")).toHaveCount(1);
  await expect(page.locator(".transfers")).toContainText(note);
  await capture(page, "transfer");
  const after = await api.from("pet_units").select("current_habitat_id").eq("id", fish).single();
  expect(after.data?.current_habitat_id).toBe(next);
  const moves = await api.from("unit_transfers").select("from_habitat_id,to_habitat_id,note").eq("pet_unit_id", fish);
  expect(moves.data).toEqual([{ from_habitat_id: old, to_habitat_id: next, note }]);
  await insertLegacy([seed(0, "喂粮量", 0.7, next)]);

  await link(page, "照护模板").click();
  await expect(page.locator(".template-rows li")).toHaveCount(5);
  await page.setViewportSize({ width: 390, height: 964 });
  await capture(page, "templates");
  await page.setViewportSize({ width: 390, height: 844 });
  await link(page, "历史记录").click();
  const rows = page.locator(".history li");
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(0)).toContainText("喂粮量 0.7 克");
  await expect(rows.nth(0)).toContainText("当时环境 · 新鱼缸");
  await expect(rows.nth(1)).toContainText("旧鱼缸 → 新鱼缸");
  await expect(rows.nth(1)).toContainText(note);
  await expect(rows.nth(2)).toContainText("喂粮量 0.5 克");
  await expect(rows.filter({ hasText: "当时环境 · 旧鱼缸" })).toHaveCount(5);
  const picker = page.getByLabel("选择趋势模板");
  await expect(picker.locator("option")).toHaveCount(2);
  const dots = page.locator(".recharts-line-dot");
  await picker.selectOption(byName("换水量").id);
  await expect(dots).toHaveCount(2);
  await expect(page.locator("path.recharts-line-curve")).toBeVisible();
  await picker.selectOption(byName("喂粮量").id);
  await expect(dots).toHaveCount(4);
  await expect(page.locator("path.recharts-line-curve")).toHaveAttribute("d", /L/);
  await capture(page, "history");
  await page.setViewportSize({ width: 390, height: 1410 });
  await capture(page, "history-expanded");
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator(".pet-graph svg").first()).toBeVisible();
  await capture(page, "history-small");
  await page.setViewportSize({ width: 390, height: 844 });
  await link(page, "全部档案").click();
  await expect(list.filter({ hasText: "旧鱼缸" })).toContainText("0 个成员");
  await expect(list.filter({ hasText: "灯鱼群" })).toContainText("水族 · 新鱼缸");
  await capture(page, "archive");
  for (const [width, height] of [[320, 568], [492, 1065], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await capture(page, "list-" + width);
    expect((await page.locator(".app-frame").boundingBox())?.width).toBe(Math.min(width, 448));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await list.filter({ hasText: "新鱼缸" }).filter({ hasText: "环境" }).click();
  await link(page, "当前成员").click();
  await expect(page.locator("h2", { hasText: "当前缸内成员列表" })).toBeVisible();
  await expect(list).toHaveCount(1);
  await expect(list).toContainText("灯鱼群");
  await expect(link(page, "环境迁移")).toHaveCount(0);
  await capture(page, "members");
  await list.click();
  await expect(page.locator("h1")).toHaveText("灯鱼群");
  expect(cake).not.toBe(fish);
  expect(issues).toEqual([]);
});
