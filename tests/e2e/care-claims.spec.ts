import type { Page } from "@playwright/test";
import { button, capture, expect, input, login, test } from "./support";
import { localDatabase } from "../local-db";
import { shanghaiTime } from "../../src/lib/care/plan";

type Member = Parameters<typeof login>[1];

async function addMember(owner: Member, guest: Member) {
  const { data: invite } = await owner.api.rpc("family_invitation", { p_home: owner.home, p_action: "issue" }).single().throwOnError();
  await guest.api.rpc("join_family", { p_code: invite.code!, p_confirm: invite.invite_id, p_name: "小夏" }).throwOnError();
}

async function setup({ api, home }: Member) {
  const { data: pet } = await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", name: "年糕", species: "猫",
  }).select("id").single().throwOnError();
  const base = { household_id: home, pet_unit_id: pet.id };
  const { data } = await api.from("care_templates").insert([
    { ...base, title: "晚饭", planned_time: "18:55" },
    { ...base, title: "换水", field_type: "number", unit_label: "毫升" },
    { ...base, title: "活动观察", field_type: "text", schedule_cron: "custom" },
  ]).select("id,title,revision").throwOnError();
  return data.find((task) => task.title === "晚饭")!;
}

async function open(page: Page, person: Member) {
  await login(page, person);
  const initial = page.waitForResponse("**/api/care/sync");
  await page.goto("/");
  expect((await initial).ok()).toBe(true);
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 2");
}

async function sync(page: Page, event = "focus") {
  const checked = page.waitForResponse("**/api/care/sync");
  await page.evaluate((name) => window.dispatchEvent(new Event(name)), event);
  const summary = await (await checked).json();
  expect(Object.keys(summary).sort()).toEqual(["day", "stamp", "time"]);
}

const dinner = (page: Page) => page.locator(".care-tasks li").filter({ hasText: "晚饭" });

test("同一顿饭两人接手只有一人成功，另一人核对后仍能记录，双方更新", async ({ page, family, browser, baseURL }) => {
  const a = await family(), b = await family(true);
  await addMember(a, b);
  const meal = await setup(a);
  const partner = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  const release = Promise.withResolvers<void>();
  try {
    await Promise.all([open(page, a), open(partner, b)]);
    await button(page, "全家").click();
    await expect(page.locator(".care-claim")).toHaveCount(2);
    await expect(button(page, "我来做年糕的活动观察")).toHaveCount(0);
    await capture(page, "claim-start");
    // 先让旧页发起请求，但暂不放行。另一台设备拿到服务器确认后，旧请求必须冲突。
    const waiting = Promise.withResolvers<void>();
    await page.route("**/api/care/claim", async (route) => {
      waiting.resolve();
      await release.promise;
      await route.continue();
    }, { times: 1 });
    const stale = page.waitForResponse("**/api/care/claim");
    await button(page, "我来做年糕的晚饭").click();
    await waiting.promise;
    await expect(dinner(page)).not.toContainText("你正在准备");
    await button(partner, "我来做晚饭").click();
    await expect(dinner(partner)).toContainText("你正在准备");
    await expect(button(partner, "交回晚饭")).toBeVisible();
    await capture(partner, "claim-mine");
    release.resolve();
    expect((await stale).status()).toBe(409);
    await expect(dinner(page)).toContainText("小夏正在准备");
    await expect(button(page, "交回年糕的晚饭")).toHaveCount(0);
    await expect(page.locator(".care-count")).toHaveText("已做 0 / 2");
    const { data: claims } = await a.api.from("care_claims").select("claimed_by,template_id").throwOnError();
    expect(claims).toEqual([{ claimed_by: b.uid, template_id: meal.id }]);
    expect((await a.api.from("care_logs").select("id").throwOnError()).data).toHaveLength(0);
    await capture(page, "claim-family");
    await button(page, "完成年糕的晚饭").click();
    await expect(page.getByRole("dialog")).toContainText("小夏正在准备");
    await button(page, "返回照护清单").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button(page, "完成年糕的晚饭").click();
    await button(page, "确认已经做完，记一笔").click();
    await expect(page.locator(".care-count")).toHaveText("已做 1 / 2");
    await sync(partner);
    await expect(dinner(partner)).toHaveCount(0);
    await expect(partner.locator(".care-count")).toHaveText("已做 1 / 2");
    expect((await b.api.from("care_claims").select("claim_id").throwOnError()).data).toHaveLength(0);
    expect((await b.api.from("care_logs").select("executor_user_id,template_id").throwOnError()).data)
      .toEqual([{ executor_user_id: a.uid, template_id: meal.id }]);
  } finally { release.resolve(); await partner.close(); }
});

test("未确认接手不报成功，重新联网核对后交回，不占完成次数", async ({ page, family }) => {
  const owner = await family(), guest = await family(true);
  await addMember(owner, guest);
  await setup(owner);
  await open(page, guest);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(button(page, "我来做晚饭")).toBeDisabled();
  await sync(page, "online");
  await page.route("**/api/care/claim", async (route) => {
    expect((await route.fetch()).status()).toBe(200);
    await route.abort("failed");
  }, { times: 1 });
  await button(page, "我来做晚饭").click();
  await expect(dinner(page)).toContainText("未确认接手");
  await expect(dinner(page)).not.toContainText("你正在准备");
  await sync(page, "online");
  await expect(button(page, "交回晚饭")).toBeEnabled();
  await expect(dinner(page)).not.toContainText("未确认接手");
  await button(page, "交回晚饭").click();
  await expect(button(page, "我来做晚饭")).toBeEnabled();
  await expect(page.locator(".care-count")).toHaveText("已做 0 / 2");
  expect((await owner.api.from("care_logs").select("id").throwOnError()).data).toEqual([]);
  expect((await owner.api.from("care_claims").select("claim_id").throwOnError()).data).toEqual([]);
});

test("接手超时提醒先确认，核对后可重新接手，模板改变自动清理", async ({ page, family }) => {
  const owner = await family(), guest = await family(true);
  await addMember(owner, guest);
  const task = await setup(owner);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.clock.install();
  await login(page, owner);
  const { data: old } = await guest.api.rpc("change_care_claim", {
    p_home: owner.home, p_day: shanghaiTime(new Date()).day, p_template: task.id, p_revision: task.revision, p_action: "claim",
  }).throwOnError();
  const db = localDatabase();
  await db.connect();
  try {
    // 首屏让服务器给出至多 15 秒的有效期，再直接移动测试行的截止点。
    // 浏览器只推进 16 秒，早于正常的 30 秒轮询，不靠等待真实时钟。
    await db.query("UPDATE public.care_claims SET expires_at=least(expires_at,clock_timestamp()+interval '15 seconds') WHERE household_id=$1 AND claim_id=$2", [owner.home, old]);
    const initial = page.waitForResponse("**/api/care/sync");
    await page.goto("/");
    await initial;
    await expect(dinner(page)).toContainText("小夏正在准备");
    await db.query("UPDATE public.care_claims SET expires_at=clock_timestamp() WHERE household_id=$1 AND claim_id=$2", [owner.home, old]);
  } finally { await db.end(); }
  const timed = page.waitForResponse("**/api/care/sync");
  await page.clock.fastForward(16000);
  await timed;
  await expect(dinner(page)).toContainText("接手已超时，先确认是否已做");
  await expect(dinner(page)).not.toContainText("小夏正在准备");
  await capture(page, "claim-expired");
  await button(page, "我来做晚饭").click();
  await expect(page.getByRole("dialog")).toContainText("家人可能已经做了");
  await capture(page, "claim-review");
  await button(page, "确认还没做，我来做").click();
  await expect(button(page, "交回晚饭")).toBeEnabled();
  const { data: renewed } = await owner.api.from("care_claims").select("claim_id,claimed_by").single().throwOnError();
  expect(renewed.claim_id).not.toEqual(old);
  expect(renewed.claimed_by).toBe(owner.uid);
  await guest.api.from("care_templates").update({ title: "新晚饭" }).eq("id", task.id).throwOnError();
  await sync(page);
  await expect(button(page, "我来做新晚饭")).toBeEnabled();
  expect((await owner.api.from("care_claims").select("claim_id").throwOnError()).data).toEqual([]);
});

test("单人家庭保持一键完成，新成员加入后可接手数值任务，拒绝旧身份", async ({ page, family }) => {
  const owner = await family(), guest = await family(true);
  const meal = await setup(owner);
  const form = { expected_home: owner.home, expected_user: owner.uid, day: shanghaiTime(new Date()).day,
    template: meal.id, revision: meal.revision, action: "claim" };
  expect((await page.request.post("/api/care/claim", { form })).status()).toBe(401);
  await open(page, owner);
  await expect(page.locator(".care-claim")).toHaveCount(0);
  await button(page, "完成晚饭").click();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 2");
  await addMember(owner, guest);
  await sync(page);
  await expect(button(page, "我来做换水")).toBeVisible();
  expect((await page.request.post("/api/care/claim", { form: { ...form, expected_user: guest.uid } })).status()).toBe(409);
  await button(page, "我来做换水").click();
  await expect(button(page, "交回换水")).toBeEnabled();
  await button(page, "记录换水").click();
  await input(page, "value").fill("120");
  await button(page, "保存记录").click();
  await expect(page.locator(".care-count")).toHaveText("已做 2 / 2");
  expect((await owner.api.from("care_claims").select("claim_id").throwOnError()).data).toHaveLength(0);
});

test("填写时家人接手，提示与到点提醒同步，家人离开后保留草稿", async ({ page, family }) => {
  const owner = await family(), guest = await family(true);
  await addMember(owner, guest);
  await setup(owner);
  const { data: water } = await owner.api.from("care_templates").update({ planned_time: "00:00" })
    .eq("household_id", owner.home).eq("title", "换水").select("id,revision").single().throwOnError();
  await page.setViewportSize({ width: 1080, height: 850 });
  await open(page, owner);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text().slice(0, 120)); });
  const { day, time } = shanghaiTime(new Date());
  const quiet = (hours: number) => String((Number(time.slice(0, 2)) + hours) % 24).padStart(2, "0") + ":00";
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key, value);
    window.dispatchEvent(new Event("storage"));
  }, ["pet:reminders:" + owner.uid + ":" + owner.home, quiet(2) + "/" + quiet(3)]);
  await expect(page.locator(".care-prompt")).toContainText("换水");
  await button(page, "记录换水").click();
  await input(page, "value").fill("160");
  await guest.api.rpc("change_care_claim", { p_home: owner.home, p_template: water.id, p_revision: water.revision,
    p_day: day, p_action: "claim" }).throwOnError();
  await sync(page);
  await expect(page.getByRole("dialog")).toContainText("小夏正在准备");
  await expect(page.locator(".care-due-claim")).toContainText("小夏正在准备");
  await expect(input(page, "value")).toHaveValue("160");
  await capture(page, "claim-draft");
  await owner.api.rpc("change_member", { p_home: owner.home, p_member: guest.uid, p_action: "remove" }).throwOnError();
  await sync(page);
  await expect(page.locator(".care-claim")).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText("小夏");
  await expect(input(page, "value")).toHaveValue("160");
  await button(page, "保存记录").click();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 2");
  expect((await owner.api.from("care_claims").select("claim_id").throwOnError()).data).toEqual([]);
  expect(errors).toEqual([]);
});
