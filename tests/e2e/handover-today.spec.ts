import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { shanghaiTime } from "../../src/lib/care/plan";
import { localDatabase } from "../local-db";
import { button, capture, expect, input, link, login, test } from "./support";

const endpoint = "/api/handover/today";
type Person = Parameters<typeof login>[1];

async function setup(owner: Person, helper?: Person) {
  const { api, home } = owner;
  if (helper) {
    const { data: invite } = await api.rpc("family_invitation", { p_home: home, p_action: "issue" }).single().throwOnError();
    await helper.api.rpc("join_family", { p_code: invite.code!, p_confirm: invite.invite_id, p_name: "阿禾" }).throwOnError();
  }
  const { data: pet } = await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", name: "年糕", species: "猫", private_medical_notes: "私密病历",
  }).select("id").single().throwOnError();
  const ids = { household_id: home, pet_unit_id: pet.id };
  const { data: tasks } = await api.from("care_templates").insert([
    { ...ids, title: "换水", field_type: "number", unit_label: "毫升", planned_time: "09:00" },
    { ...ids, title: "午饭", planned_time: "12:00" },
    { ...ids, title: "晚饭", planned_time: "19:00" },
    { ...ids, title: "梳毛" },
    { ...ids, title: "收好玩具" },
  ], { defaultToNull: false }).select("id,title,revision").throwOnError();
  const task = (name: string) => tasks.find((row) => row.title === name)!;
  async function issue(who: string, names: string[]) {
    const { data: token } = await api.rpc("issue_handover", {
      p_home: home, p_pet: pet.id, p_pet_name: "年糕", p_species: "猫", p_caregiver: who,
      p_until: new Date(Date.now() + 86400000).toISOString(), p_tasks: names.map((n) => task(n).id),
      p_versions: names.map((n) => task(n).revision), p_instructions: "朋友专用叮嘱",
    }).throwOnError();
    const { data: grant } = await api.from("handover_grants").select("id").eq("household_id", home)
      .eq("caregiver_name", who).single().throwOnError();
    return { token, grant: grant.id };
  }
  function args(name: string) {
    return { p_home: home, p_template: task(name).id, p_revision: task(name).revision, p_day: shanghaiTime(new Date()).day };
  }
  const save = (name: string) => api.rpc("save_care", { ...args(name), p_request: randomUUID(), p_pet: pet.id }).throwOnError();
  return { ...await issue("小夏", ["换水", "午饭", "晚饭", "梳毛"]), issue, args, task, save };
}

async function manage(page: Page, owner: Person) {
  await login(page, owner);
  await link(page, "我的").click();
  await page.locator(".hand-link").click();
  await expect(page.locator("h1")).toHaveText("限时托管");
}
const card = (page: Page, name = "小夏") => page.locator(".hand-receipt").filter({ hasText: name });
const sheet = (page: Page) => page.getByRole("dialog", { name: "今日交接" });
async function open(page: Page, name = "小夏") {
  const response = page.waitForResponse("**" + endpoint);
  await card(page,name).getByRole("button", { name: "查看今日交接" }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  expect(result.headers()["cache-control"]).toContain("no-store");
  await expect(sheet(page).locator(".hand-next")).toBeVisible();
  return result;
}

test("两份托管、家人完成与接手分开显示，打开小结才取数，回到全家待办继续核对", async ({ page, family, browser, baseURL }) => {
  const owner = await family(), helper = await family(true);
  const { token, issue, args, save } = await setup(owner, helper);
  const other = await issue("小东", ["梳毛"]);
  await save("午饭");
  await helper.api.rpc("change_care_claim", { ...args("晚饭"), p_action: "claim" }).throwOnError();
  const guest = await browser.newPage({ baseURL });
  try {
    await guest.goto("/handover/" + token);
    await button(guest, "接收托管").click();
    await expect(guest.locator("h1")).toHaveText("年糕");
    await expect(guest.locator("body")).not.toContainText(/收好玩具|今日交接|阿禾|私密病历/);
    const projection = await (await guest.request.get(guest.url() + "/action")).text();
    expect(projection).not.toMatch(/收好玩具|今日交接|阿禾|私密病历|preparing/);
    await guest.locator(".care-task").filter({ hasText: "换水" }).click();
    await input(guest,"value").fill("160");
    await button(guest, "保存记录").click();
    await expect(guest.locator(".care-count")).toHaveText("2/4");
    await guest.goto("/handover/" + other.token);
    await button(guest, "接收托管").click();
    await guest.locator(".care-task").filter({ hasText: "梳毛" }).click();
    await expect(guest.locator(".care-count")).toHaveText("1/1");
  } finally { await guest.close(); }

  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (["error","warning"].includes(m.type())) errors.push(m.text().slice(0,100)); });
  let requests = 0;
  page.on("request", (r) => { if (r.url().endsWith(endpoint)) requests++; });
  await manage(page, owner);
  await expect(card(page)).toContainText("160 毫升");
  expect(requests).toBe(0);
  await capture(page, "today-start");
  const response = await open(page);
  const data = await response.text();
  for (const privateValue of [owner.uid, owner.home, helper.uid, token, "私密病历", "朋友专用叮嘱", "browser_digest"]) {
    expect(data.includes(privateValue)).toBe(false);
  }
  const view = sheet(page);
  await expect(view.locator(".hand-recent")).toContainText("换水 · 160 毫升");
  await expect(view.getByText(/换水 · 160 毫升/)).toHaveCount(1);
  await expect(view.locator(".hand-next")).toContainText("19:00晚饭");
  await expect(view.locator(".hand-next")).toContainText("阿禾正在准备");
  await expect(view.locator(".hand-done").filter({ hasText: "家里已完成" })).toContainText("午饭");
  await expect(view.locator(".hand-done").filter({ hasText: "其他托管已记" })).toContainText("梳毛");
  await expect(view.locator(".hand-waiting")).toContainText("收好玩具");
  await expect(view.locator(".hand-waiting")).toContainText("未授权");
  await capture(page, "today-shared");
  await link(page, "查看全家待办").click();
  await expect(button(page, "全家")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".care-count")).toHaveText("已做 3 / 5");
  await expect(page.locator(".care-claim").filter({ hasText: "阿禾正在准备" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("今天到期与未接收即撤销均可看，零点以前的历史不加载，320 像素长任务可核对", async ({ page, family }) => {
  const owner = await family();
  const { grant, issue, task } = await setup(owner);
  const stopped = await issue("阿圆", ["晚饭"]);
  const old = await issue("上周", ["晚饭"]);
  await owner.api.rpc("revoke_handover", { p_home: owner.home, p_grant: stopped.grant }).throwOnError();
  await owner.api.from("care_templates").update({ title: "把阳台水盆洗干净再换上今天的新水，收好旁边的小碗" })
    .eq("id",task("换水").id).throwOnError();
  await owner.api.from("care_templates").update({ is_active: false }).eq("id",task("梳毛").id).throwOnError();
  const db = localDatabase();
  await db.connect();
  try {
    await db.query(`WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date::timestamp AT TIME ZONE 'Asia/Shanghai' AS start_at)
      UPDATE public.handover_grants SET created_at=d.start_at-interval '1 day',claimed_at=d.start_at-interval '1 hour',
        expires_at=CASE WHEN id=$1 THEN d.start_at+(now()-d.start_at)/2 ELSE d.start_at END
      FROM d WHERE id IN ($1,$2)`,[grant,old.grant]);
  } finally { await db.end(); }
  await page.setViewportSize({ width: 320, height: 720 });
  await manage(page,owner);
  await page.locator(".hand-ended > summary").click();
  await expect(card(page,"上周")).toHaveCount(1);
  await expect(card(page,"上周").locator(".hand-open-today")).toHaveCount(0);
  const past = await page.request.get(endpoint, { headers: { "x-pet-home": owner.home, "x-pet-grant": old.grant } });
  expect(past.status()).toBe(410);
  await open(page);
  await expect(sheet(page)).toContainText("已到期");
  await expect(sheet(page)).toContainText("已调整或停用 · 换水、梳毛");
  await expect(sheet(page)).toContainText("今天还没有有效回执");
  expect(await sheet(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await capture(page, "today-ended");
  await button(page,"关闭").click();
  await expect(sheet(page)).toHaveCount(0);
  await open(page,"阿圆");
  await expect(sheet(page)).toContainText("已撤销 · 未接收");
  await expect(sheet(page)).toContainText("家里核对");
  await button(page,"关闭").click();
  await expect(sheet(page)).toHaveCount(0);
});

test("刷新时只读取打开的这一份，交回、打卡、撤销及失去户主身份都会重新核对", async ({ page, family }) => {
  const owner = await family(), helper = await family(true);
  const { grant, args, save } = await setup(owner, helper);
  await page.clock.install();
  const requested: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith(endpoint)) requested.push(r.headers()["x-pet-grant"]); });
  await manage(page, owner);
  await open(page);
  await expect(sheet(page)).toContainText("待接收");
  await helper.api.rpc("change_care_claim", { ...args("午饭"), p_action: "claim" }).throwOnError();
  await page.clock.fastForward(21000);
  await expect(sheet(page)).toContainText("阿禾正在准备");
  const { data: mark } = await helper.api.from("care_claims").select("claim_id").single().throwOnError();
  await helper.api.rpc("change_care_claim", { ...args("午饭"), p_action: "release", p_previous: mark.claim_id }).throwOnError();
  await save("午饭");
  await button(page, "刷新交接").click();
  await expect(sheet(page).locator(".hand-done")).toContainText("午饭");
  await expect(sheet(page)).not.toContainText("阿禾正在准备");
  await owner.api.rpc("revoke_handover", { p_home: owner.home, p_grant: grant }).throwOnError();
  await page.clock.fastForward(21000);
  await expect(sheet(page)).toContainText("已撤销 · 未接收");
  const db = localDatabase();
  await db.connect();
  try {
    await db.query("UPDATE public.household_members SET role='member' WHERE household_id=$1 AND user_id=$2", [owner.home,owner.uid]);
    const denied = page.waitForResponse("**" + endpoint);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect((await denied).status()).toBe(403);
    await expect(sheet(page).getByRole("alert")).toContainText("户主");
    await expect(sheet(page)).not.toContainText(/年糕|午饭|阿禾/);
  } finally {
    await db.query("UPDATE public.household_members SET role='owner' WHERE household_id=$1 AND user_id=$2", [owner.home,owner.uid]);
    await db.end();
  }
  expect(new Set(requested)).toEqual(new Set([grant]));
  await button(page,"关闭").click();
  await expect(sheet(page)).toHaveCount(0);
  const count = requested.length;
  await page.clock.fastForward(45000);
  expect(requested).toHaveLength(count);
});

test("未登录、跨户与普通成员不能打开交接，换家庭的旧请求无法读取新家庭", async ({ page, family }) => {
  const owner = await family(), helper = await family(true), other = await family();
  const { grant } = await setup(owner,helper);
  const foreign = await setup(other);
  const get = (home: string, id: string) => page.request.get(endpoint, { headers: { "x-pet-home": home, "x-pet-grant": id } });
  expect((await get(owner.home,grant)).status()).toBe(401);
  await login(page, helper);
  const denied = await get(owner.home,grant);
  expect(denied.status()).toBe(403);
  expect(await denied.text()).toBe("");
  await page.context().clearCookies();
  await login(page, other);
  expect((await get(owner.home,grant)).status()).toBe(403);
  expect((await get(other.home,grant)).status()).toBe(403);
  expect((await get(other.home,"wrong")).status()).toBe(400);
  expect((await get(other.home,foreign.grant)).status()).toBe(200);
});

test("离线清除旧交接，恢复后读取新版本，失败可重试且迟到的旧请求不能覆盖", async ({ page, family }) => {
  const owner = await family();
  const { save } = await setup(owner);
  await page.setViewportSize({ width: 1080, height: 850 });
  await manage(page, owner);
  await open(page);
  const before = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), finished = Promise.withResolvers<void>();
  await page.route("**" + endpoint, async (route) => {
    const past = await route.fetch();
    before.resolve();
    await release.promise;
    try { await route.fulfill({ response: past }); } finally { finished.resolve(); }
  }, { times: 1 });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await before.promise;
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(sheet(page).getByRole("alert")).toContainText("暂时无法核对");
    await expect(sheet(page)).not.toContainText("小夏");
    await save("午饭");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(sheet(page).locator(".hand-done")).toContainText("午饭");
  } finally { release.resolve(); }
  await finished.promise;
  await expect(sheet(page).locator(".hand-done")).toContainText("午饭");
  await page.route("**" + endpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await button(page, "刷新交接").click();
  await expect(sheet(page).getByRole("alert")).toContainText("暂时无法核对");
  await button(page, "重新核对").click();
  await expect(sheet(page).locator(".hand-done")).toContainText("午饭");
  await capture(page,"today-online");
});

test("交接打开期间按接手截止提前核对，托管人打卡后显示唯一回执，撤销后恢复待核对", async ({ page, family, browser, baseURL }) => {
  const owner = await family(), helper = await family(true);
  const { token, grant, args, task, save } = await setup(owner,helper);
  await save("午饭");
  await save("晚饭");
  await save("梳毛");
  await save("收好玩具");
  const guest = await browser.newPage({ baseURL });
  const db = localDatabase();
  await db.connect();
  try {
    await guest.goto("/handover/" + token);
    await button(guest,"接收托管").click();
    await expect(guest.locator(".care-count")).toHaveText("3/4");
    await page.bringToFront();
    await page.clock.install();
    await manage(page,owner);
    const { data: id } = await helper.api.rpc("change_care_claim", { ...args("换水"),p_action: "claim" }).throwOnError();
    // 用服务器给出的到期时间驱动浏览器，早于常规的 20 秒轮询。
    await db.query("UPDATE public.care_claims SET expires_at=least(expires_at,clock_timestamp()+interval '12 seconds') WHERE claim_id=$1", [id]);
    await open(page);
    await expect(sheet(page).locator(".hand-next")).toContainText("阿禾正在准备");
    await db.query("UPDATE public.care_claims SET expires_at=clock_timestamp() WHERE claim_id=$1", [id]);
    const checked = page.waitForResponse("**" + endpoint);
    await page.clock.fastForward(13000);
    await checked;
    await expect(sheet(page).locator(".hand-next")).toContainText("接手已超时");
    await expect(sheet(page)).not.toContainText("阿禾");
    const action = guest.url() + "/action";
    const entry = await guest.request.post(action, { headers: { origin: baseURL! }, form: {
      action: "record", task: task("换水").id, day: shanghaiTime(new Date()).day, request: randomUUID(), value: "150",
    } });
    expect(entry.status()).toBe(200);
    await page.clock.fastForward(21000);
    await expect(sheet(page).locator(".hand-next")).toContainText("今天的计划都已记录");
    await expect(sheet(page).getByText(/换水 · 150 毫升/)).toHaveCount(1);
    await capture(page,"today-complete");
    const { data: log } = await owner.api.from("care_logs").select("id").eq("handover_grant_id",grant).single().throwOnError();
    await owner.api.rpc("void_handover_log", { p_home: owner.home, p_grant: grant, p_log: log.id }).throwOnError();
    await button(page,"刷新交接").click();
    await expect(sheet(page).locator(".hand-next")).toContainText("换水");
    await expect(sheet(page).locator(".hand-recent")).toContainText("今天还没有有效回执");
    await expect(sheet(page)).not.toContainText(/150 毫升|阿禾|已超时/);
  } finally {
    await guest.close();
    await db.end();
  }
});
