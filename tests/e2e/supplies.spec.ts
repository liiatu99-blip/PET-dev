import { type Page } from "@playwright/test";
import { button, capture, expect, input, link, login, test } from "./support";
import { localDatabase } from "../local-db";

const supplies = (page: Page) => page.getByRole("link", { name: /全家补货单/ });
const sheet = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

async function checkNow(page: Page) {
  const checked = page.waitForResponse((response) => response.url().includes("/api/care/sync") && response.ok());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await checked;
}

test("家人从照护页共同补货，认领、询价、实付、到期和再买与照护分开", async ({ page, browser, baseURL, family }) => {
  const owner = await family(), second = await family(true);
  const { api, home } = owner;
  const { data: invite } = await api.rpc("family_invitation", { p_home: home, p_action: "issue" }).single().throwOnError();
  await second.api.rpc("join_family", { p_code: invite.code!, p_confirm: invite.invite_id, p_name: "小夏" }).throwOnError();
  await api.rpc("start_first_pet", { p_home: home, p_kind: "individual", p_species: "猫", p_name: "年糕",
    p_tasks: [{ title: "晚饭", field_type: "boolean", schedule_cron: "daily" }] }).throwOnError();
  const partner = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  const issues: string[] = [];
  for (const client of [page, partner]) {
    client.on("pageerror", (error) => issues.push(error.message));
    client.on("console", (m) => { if (["error", "warning"].includes(m.type())) issues.push(m.text().slice(0, 150)); });
  }
  try {
    await login(page, owner);
    await link(page, "照护").click();
    await expect(page.locator(".care-count")).toHaveText("已做 0 / 1");
    await supplies(page).click();
    await expect(page).toHaveTitle("全家补货单 · PET");
    await expect(page).toHaveURL(/\/supplies$/);
    await capture(page, "supply-empty");
    await button(page, "添一件用品").click();
    await input(page, "name").fill("豆腐猫砂");
    await input(page, "spec").fill("原味 6 L × 2 袋");
    await button(page, "加入待买").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, "豆腐猫砂")).toContainText("原味 6 L");
    await button(page, "添用品").click();
    await button(page, "今天买过").click();
    await input(page, "name").fill("成猫主粮");
    await input(page, "spec").fill("三文鱼味 2 kg");
    await input(page, "price").fill("129.90");
    await button(page, "30 天").click();
    await button(page, "记下购买").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, "成猫主粮")).toContainText("¥129.90");
    await link(page, "返回").click();
    await expect(supplies(page)).toContainText("1 件待买");
    await capture(page, "supply-home");
    await login(partner, second);
    await partner.goto("/supplies");
    await button(partner, "我来买").click();
    await expect(row(partner, "豆腐猫砂")).toContainText("我已接手");
    await checkNow(page);
    await expect(supplies(page)).toContainText("1 件已接手");
    await supplies(page).click();
    await expect(row(page, "豆腐猫砂")).toContainText("小夏已接手");
    await expect(row(page, "豆腐猫砂").getByRole("button")).toHaveCount(0);
    await capture(page, "supply-shared");
    await button(partner, "买好了").click();
    await input(partner, "price").fill("49.90");
    await button(partner, "14 天").click();
    await capture(partner, "supply-receipt");
    await button(partner, "确认买好了").click();
    await expect(sheet(partner)).toHaveCount(0);
    await checkNow(page);
    await expect(row(page, "豆腐猫砂")).toContainText("小夏买的");
    await expect(row(page, "豆腐猫砂")).toContainText("¥49.90");
    const { data: item } = await api.from("household_supplies").select("*").eq("name", "豆腐猫砂").single().throwOnError();
    expect(item.remind_days).toEqual(14);
    expect(item.bought_by).toBe(second.uid);
    expect(Date.parse(item.need_on!) - Date.parse(item.bought_on!)).toBe(14 * 86400000);
    await link(page, "照护").click();
    await expect(supplies(page)).toContainText("缺什么");
    const db = localDatabase();
    await db.connect();
    try {
      await db.query("UPDATE public.household_supplies SET need_on=bought_on,bought_on=bought_on-14 WHERE id=$1 AND household_id=$2", [item.id, home]);
    } finally { await db.end(); }
    await checkNow(page);
    await expect(supplies(page)).toContainText("1 件待买");
    await expect(page.locator(".care-count")).toHaveText("已做 0 / 1");
    await supplies(page).click();
    await expect(row(page, "豆腐猫砂")).toContainText("¥49.90");
    await capture(page, "supply-list");
    await button(page, "问门店").click();
    const quote = sheet(page).getByRole("textbox");
    await expect(quote).toHaveValue(/豆腐猫砂.+原味 6 L × 2 袋/);
    expect(await quote.inputValue()).not.toMatch(/小夏|年糕|成猫主粮|129|49\.90|http|@/);
    await capture(page, "supply-quote");
    // 在测试页截取文案，避免改动操作系统剪贴板。
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
      value: { writeText: async (text: string) => { document.body.dataset.copied = text; } } }));
    await button(page, "复制询价文字").click();
    await expect(button(page, "已复制")).toBeVisible();
    expect(await page.locator("body").getAttribute("data-copied")).toBe(await quote.inputValue());
    await button(page, "关闭").click();
    await row(page, "成猫主粮").getByRole("button", { name: "加入待买" }).click();
    await expect(row(page, "成猫主粮")).toContainText("我来买");
    await expect(page.locator(".supply-item")).toHaveCount(2);
    expect((await api.from("care_logs").select("id").throwOnError()).data).toHaveLength(0);
    expect(issues).toEqual([]);
  } finally { await partner.close(); }
});

test("旧的购买表单不能覆盖家人认领，离家自动释放，修改和移除前需核对", async ({ page, family }) => {
  const owner = await family(), person = await family(true);
  const { api, home } = owner;
  const { data: invite } = await api.rpc("family_invitation", { p_home: home, p_action: "issue" }).single().throwOnError();
  await person.api.rpc("join_family", { p_code: invite.code!, p_confirm: invite.invite_id, p_name: "阿南" }).throwOnError();
  await api.rpc("change_supply", { p_home: home, p_action: "add", p_name: "滤材" }).throwOnError();
  await login(page, owner);
  await link(page, "我的").click();
  await supplies(page).click();
  await button(page, "买好了").click();
  await input(page, "price").fill("29");
  const { data: first } = await person.api.from("household_supplies").select("id, revision").single().throwOnError();
  await person.api.rpc("change_supply", { p_home: home, p_action: "claim", p_id: first.id, p_revision: first.revision }).throwOnError();
  await checkNow(page);
  await expect(sheet(page).getByRole("alert")).toContainText("请核对最新状态");
  await expect(button(page, "确认买好了")).toHaveCount(0);
  await button(page, "回到补货单").click();
  await expect(row(page, "滤材")).toContainText("阿南已接手");
  await person.api.rpc("change_member", { p_home: home, p_member: person.uid, p_action: "remove" }).throwOnError();
  await checkNow(page);
  await expect(row(page, "滤材")).toContainText("买好了");
  await button(page, "滤材的更多操作").click();
  await button(page, "修改用品").click();
  await input(page, "spec").fill("细棉 4 片");
  await button(page, "保存").click();
  await expect(row(page, "滤材")).toContainText("细棉 4 片");
  await button(page, "滤材的更多操作").click();
  await button(page, "从补货单移除").click();
  await button(page, "取消").click();
  await expect(row(page, "滤材")).toBeVisible();
  await button(page, "滤材的更多操作").click();
  await button(page, "从补货单移除").click();
  await button(page, "确认移除").click();
  await expect(button(page, "添一件用品")).toBeVisible();
  await link(page, "返回").click();
  await expect(page).toHaveURL(/\/profile$/);
});

test("小屏首次记购买，重复添加不覆盖，停用提醒与还够用不需要实际消费", async ({ page, family }) => {
  const owner = await family();
  await login(page, owner);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/supplies");
  await button(page, "添一件用品").click();
  await button(page, "今天买过").click();
  await input(page, "name").fill("提摩西草");
  await input(page, "spec").fill("一割 1 kg");
  await input(page, "price").fill("52.389");
  await button(page, "记下购买").click();
  await expect(sheet(page).getByRole("alert")).toContainText("两位小数");
  await input(page, "price").fill("52.38");
  await button(page, "自定").click();
  await input(page, "days").fill("21");
  await button(page, "记下购买").click();
  await expect(row(page, "提摩西草")).toContainText("¥52.38");
  await button(page, "添用品").click();
  await input(page, "name").fill("提摩西草");
  await input(page, "spec").fill("一割1KG");
  await sheet(page).getByRole("button", { name: "加入待买" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("同名同规格");
  await button(page, "关闭").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator(".supply-item")).toHaveCount(1);
  await row(page, "提摩西草").getByRole("button", { name: "加入待买" }).click();
  await button(page, "提摩西草的更多操作").click();
  await button(page, "还够用，晚点提醒").click();
  await button(page, "7 天").click();
  await button(page, "保存").click();
  await expect(sheet(page)).toHaveCount(0);
  await row(page, "提摩西草").getByRole("button", { name: /提醒/ }).click();
  await expect(button(page, "7 天")).toHaveAttribute("aria-pressed", "true");
  await button(page, "不提醒").click();
  await button(page, "保存").click();
  await expect(row(page, "提摩西草")).toContainText("设提醒");
  await expect(row(page, "提摩西草")).toContainText("¥52.38");
  await capture(page, "supply-small");
  await page.setViewportSize({ width: 1280, height: 900 });
  await capture(page, "supply-desktop");
});
