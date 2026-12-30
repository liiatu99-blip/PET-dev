import { localDatabase } from "../local-db";
import { randomUUID } from "node:crypto";
import { dayOfWeek, shanghaiTime } from "../../src/lib/care/plan";
import { button, capture, expect, input, link, login, test } from "./support";

for (const lostWrite of [false, true]) {
  test(`托管重新联网后清除读取错误，${lostWrite ? "保留未确认的提交" : "显示主人刚完成的任务"}`, async ({ page, family }) => {
    const { api, home } = await family();
    const { data: pet } = await api.from("pet_units").insert({
      household_id: home, unit_type: "habitat", name: "小鱼的家", species: "水族",
    }).select("id").single().throwOnError();
    const { data: task } = await api.from("care_templates").insert({
      household_id: home, pet_unit_id: pet.id, title: "换水", field_type: "boolean",
    }).select("id,revision").single().throwOnError();
    const { data: token } = await api.rpc("issue_handover", {
      p_home: home, p_pet: pet.id, p_pet_name: "小鱼的家", p_species: "水族", p_caregiver: "小夏",
      p_until: new Date(Date.now() + 86400000).toISOString(), p_tasks: [task.id], p_versions: [task.revision], p_instructions: null,
    }).throwOnError();
    await page.goto("/handover/" + token);
    await button(page, "接收托管").click();
    await expect(page.locator(".care-count")).toHaveText("0/1");
    const action = page.url() + "/action";
    const online = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
    const disconnected = page.getByText(/暂时连不上/);
    const uncertain = page.getByText(/无法确认提交结果/);
    if (lostWrite) {
      await page.route(action, async (route) => {
        expect(route.request().method()).toBe("POST");
        expect((await route.fetch()).status()).toBe(200);
        await route.abort("failed");
      }, { times: 1 });
      await page.locator(".care-task").click();
      await expect(uncertain).toBeVisible();
    }
    await page.route(action, (route) => route.abort("failed"), { times: 1 });
    await online();
    await expect(disconnected).toBeVisible();
    if (!lostWrite) {
      await api.rpc("save_care", { p_home: home, p_pet: pet.id, p_template: task.id, p_revision: task.revision,
        p_day: shanghaiTime(new Date()).day, p_request: randomUUID() }).throwOnError();
    }
    await online();
    await expect(page.locator(".care-count")).toHaveText("1/1");
    await expect(page.locator(".care-task")).toContainText("已完成");
    if (lostWrite) {
      await expect(uncertain).toBeVisible();
      await expect(page.getByText(/记好了/)).toHaveCount(0);
    }
    await expect(disconnected).toHaveCount(0);
    expect((await api.from("care_logs").select("id").eq("template_id", task.id).throwOnError()).data).toHaveLength(1);
  });
}

test("主人定向托管，照护人确认接收、填报，户主查看回执、纠错与撤销", async ({ browser, page, family, baseURL }) => {
  const owner = await family();
  const { api, home } = owner;
  const issues: string[] = [];
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const forward = await browser.newPage();
  for (const view of [page, guest, forward]) {
    view.on("pageerror", (err) => issues.push(err.message));
    view.on("console", (msg) => { if (["warning", "error"].includes(msg.type())) {
      // 关闭授权后这一个 GET 应返回 410，浏览器会为它发出资源提示。
      if (view === guest && /410/.test(msg.text()) && msg.location().url.endsWith("/action")) return;
      issues.push(msg.text());
    } });
  }
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (url: string) => {
      Object.assign(window, { sharedLink: url });
    } } });
  });
  try {
    const pet = (await api.from("pet_units").insert({ household_id: home, unit_type: "individual",
      name: "年糕", species: "犬", breed: "柯基犬", birth_date: "2020-02-01", private_medical_notes: "病历甲仅家人可见" })
      .select("id").single()).data!.id;
    const base = { household_id: home, pet_unit_id: pet };
    const tasks = await api.from("care_templates").insert([
      { ...base, title: "早上喂粮", field_type: "number", unit_label: "克", planned_time: "08:00" },
      { ...base, title: "更换饮水", planned_time: "09:00" },
      { ...base, title: "食欲观察", field_type: "text", schedule_cron: "custom" },
      { ...base, title: "家庭药箱" },
      { ...base, title: "梳毛", schedule_cron: "weekly", weekday: (dayOfWeek(shanghaiTime(new Date()).day) + 2) % 7 + 1 },
    ], { defaultToNull: false }).select("id,title");
    expect(tasks.error).toBeNull();
    const id = (title: string) => tasks.data!.find((t) => t.title === title)!.id;
    await login(page, owner);
    await link(page, "我的").click();
    await page.locator(".hand-link").click();
    await expect(page.locator("h1")).toHaveText("限时托管");
    await expect(button(page, "生成托管链接")).toBeDisabled();
    const weekly = page.getByRole("checkbox", { name: /梳毛/ });
    await expect(weekly).toBeDisabled();
    await button(page, "7 天").click();
    await expect(weekly).toBeEnabled();
    await weekly.check();
    await button(page, "24 小时").click();
    await expect(weekly).not.toBeChecked();
    await expect(button(page, "生成托管链接")).toBeDisabled();
    await input(page, "caregiver").fill("小夏");
    await input(page, "instructions").fill("粮勺在柜子里。吃完记得收碗。");
    for (const task of ["早上喂粮", "更换饮水", "食欲观察"]) {
      await page.getByRole("checkbox", { name: new RegExp(task) }).check();
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, "owner");
    await button(page, "预览朋友看到的内容").click();
    const previewSheet = page.getByRole("dialog");
    await expect(previewSheet).toContainText("粮勺在柜子里");
    await expect(previewSheet).not.toContainText(/家庭药箱|病历甲|2020-02-01/);
    await expect(previewSheet.locator(".care-task")).toHaveCount(3);
    await capture(page, "scope");
    await button(page, "确认生成链接").click();
    await button(page, "复制托管链接").click();
    await expect(page.getByRole("status")).toContainText("已复制");
    const url = await page.evaluate(() => Reflect.get(window, "sharedLink") as string);
    expect(/^[/]handover[/][a-f0-9]{64}$/.test(new URL(url).pathname)).toBeTruthy();
    await button(page, "回到托管清单").click();
    await expect(page.locator(".hand-receipt")).toContainText("待接收");
    expect((await page.content()).includes(url)).toBe(false);

    // 聊天软件预览链接不会消耗托管，首次确认后，另一浏览器不能使用原地址。
    await forward.goto(url);
    await guest.goto(url);
    expect(new URL(guest.url()).pathname).toMatch(/^[/]handover[/]session[/][a-f0-9]{24}$/);
    expect((await guest.context().cookies(guest.url())).filter((cookie) => cookie.httpOnly &&
      cookie.name.startsWith("pet_care_") && cookie.path === "/handover")).toHaveLength(1);
    const action = guest.url() + "/action";
    const preview = await guest.request.get(action);
    expect(preview.headers()["cache-control"]).toContain("no-store");
    expect(Object.keys(await preview.json()).sort()).toEqual(["accepted", "caregiver", "expires"]);
    expect(await guest.content()).not.toContain("年糕");
    await capture(guest, "invitation");
    const headers = { origin: baseURL! };
    expect((await guest.request.post(action, { headers: { origin: "https://example.org" },
      form: { action: "accept" } })).status()).toBe(403);
    await button(guest, "接收托管").click();
    await expect(guest.locator("h1")).toHaveText("年糕");
    await expect(guest.locator("nav")).toHaveCount(0);
    await expect(guest.locator(".care-task")).toHaveCount(3);
    for (const body of [await guest.content(), await (await guest.request.get(action)).text()]) {
      for (const value of ["家庭药箱", "病历甲", "2020-02-01", "private_medical_notes", "birth_date",
        "service_role", home, owner.uid, pet, id("家庭药箱"), url]) expect(body.includes(value)).toBe(false);
    }
    await capture(guest, "tasks");
    await forward.goto(url);
    await expect(forward.locator("h1")).toHaveText("这份托管已不可用");
    await forward.goto(guest.url());
    await expect(forward.locator("h1")).toHaveText("这份托管已不可用");
    const form = { action: "record", request: randomUUID(), day: shanghaiTime(new Date()).day, task: id("家庭药箱") };
    expect((await guest.request.post(action, { headers, form })).status()).toBe(403);
    await guest.locator(".care-task").filter({ hasText: "早上喂粮" }).click();
    await input(guest, "value").fill("78.5");
    await button(guest, "保存记录").click();
    await expect(guest.locator(".care-task").filter({ hasText: "早上喂粮" })).toContainText("已完成");
    await guest.locator(".care-task").filter({ hasText: "更换饮水" }).click();
    await expect(guest.locator(".care-count")).toHaveText("2/2");
    await guest.locator(".care-task").filter({ hasText: "食欲观察" }).click();
    await input(guest, "value").fill("吃完了，还舔了舔碗。");
    await button(guest, "保存记录").click();
    await expect(guest.locator(".care-task").filter({ hasText: "食欲观察" })).toContainText("记了 1 次");
    await guest.reload();
    await expect(guest.locator(".care-count")).toHaveText("2/2");
    const logs = await api.from("care_logs").select("executor_user_id,executor_name,handover_grant_id").eq("pet_unit_id", pet);
    expect(logs.data).toHaveLength(3);
    expect(logs.data!.every((log) => !log.executor_user_id && log.executor_name === "小夏" && log.handover_grant_id)).toBe(true);
    await button(page, "刷新清单").click();
    await expect(page.locator(".hand-records")).toContainText("78.5 克");
    await expect(page.locator(".hand-receipt")).toContainText("托管中");
    await capture(page, "receipts");
    await page.locator(".hand-records li").filter({ hasText: "更换饮水" }).getByRole("button").click();
    await button(page, "确认撤销").click();
    await expect(page.locator(".hand-records")).toContainText("户主已撤销");
    await button(guest, "刷新进度").click();
    await expect(guest.locator(".care-count")).toHaveText("1/2");
    await button(page, "撤销托管").click();
    await button(page, "确认撤销").click();
    await expect(page.locator(".hand-ended")).toBeVisible();
    expect((await guest.request.post(action, { headers, form: { ...form, task: id("更换饮水") } })).status()).toBe(410);
    const denied = guest.waitForResponse((r) => r.url() === action && r.status() === 410);
    await button(guest, "刷新进度").click();
    await denied;
    await expect(guest.locator("h1")).toHaveText("这份托管已不可用");
    await expect(guest.locator("main")).not.toContainText("年糕");
    await page.goto(`/pets/${pet}?tab=history`);
    await expect(page.locator(".history")).toContainText("托管 · 小夏");
    await expect(page.locator(".history")).toContainText("户主已撤销");
    expect(issues).toEqual([]);
  } finally {
    await Promise.all([guest.close(), forward.close()]);
  }
});

test("普通成员无托管管理权，模板更新收回权限，到期后表单和链接均不可用", async ({ page, family, baseURL, browser }) => {
  const owner = await family();
  const member = await family(true);
  const { api, home } = owner;
  const invite = (await api.rpc("family_invitation", { p_home: home, p_action: "issue" }).single()).data!;
  expect((await member.api.rpc("join_family", {
    p_code: invite.code!, p_confirm: invite.invite_id!, p_name: "小南",
  })).error).toBeNull();
  const { data: unit } = await api.from("pet_units").insert({
    unit_type: "habitat", household_id: home, species: "水族", name: "小鱼的家",
  }).select("id").single();
  const common = { household_id: home, pet_unit_id: unit!.id };
  const { data: tasks } = await api.from("care_templates").insert([
    { ...common, title: "水温", field_type: "number", unit_label: "°C" },
    { ...common, title: "换水", field_type: "boolean" },
  ], { defaultToNull: false }).select("id,title,revision");
  const args = {
    p_home: home, p_pet: unit!.id, p_pet_name: "小鱼的家", p_species: "水族", p_caregiver: "小夏",
    p_until: new Date(Date.now() + 86400000).toISOString(), p_instructions: null,
    p_tasks: tasks!.map((task) => task.id), p_versions: tasks!.map((task) => task.revision),
  };
  expect((await member.api.rpc("issue_handover", args)).error).toBeTruthy();
  const result = await api.rpc("issue_handover", args);
  expect(result.error).toBeNull();
  const receipt = await api.from("handover_grants").select("id").eq("household_id", home).single();
  const url = baseURL + "/handover/" + result.data;
  await login(page, member);
  await page.goto("/profile/handover");
  await expect(page).toHaveURL(/[/]profile$/);
  await expect(page.locator(".hand-link")).toHaveCount(0);
  await page.goto("/pets/" + unit!.id);
  await expect(page.locator(".hand-link")).toHaveCount(0);
  const guest = await browser.newPage();
  try {
    await guest.goto(url);
    await button(guest, "接收托管").click();
    await expect(guest.locator(".care-task")).toHaveCount(2);
    const action = guest.url() + "/action";
    const task = tasks!.find((t) => t.title === "换水")!;
    expect((await api.from("care_templates").update({ title: "只在家里看" }).eq("id", task.id)).error).toBeNull();
    const form = { action: "record", task: task.id, request: randomUUID(), day: shanghaiTime(new Date()).day };
    const headers = { origin: baseURL! };
    expect((await guest.request.post(action, { headers, form })).status()).toBe(403);
    await button(guest, "刷新进度").click();
    await expect(guest.locator(".care-task")).toHaveCount(1);
    await expect(guest.locator("main")).not.toContainText(/换水|只在家里看/);
    const ownerView = await browser.newPage({ baseURL });
    try {
      await login(ownerView, owner);
      await ownerView.goto("/profile/handover");
      await expect(ownerView.locator(".hand-changed")).toContainText("换水已调整");
    } finally { await ownerView.close(); }
    await guest.locator(".care-task").click();
    await input(guest, "value").fill("25");
    const db = localDatabase();
    await db.connect();
    try {
      await db.query("UPDATE public.handover_grants SET expires_at=now()-interval '1 second' WHERE household_id=$1 AND id=$2",
        [home, receipt.data!.id]);
    } finally { await db.end(); }
    await button(guest, "保存记录").click();
    await expect(guest.getByRole("dialog")).toHaveCount(0);
    await expect(guest.locator("h1")).toHaveText("这份托管已不可用");
    await guest.goto(url);
    await expect(guest).toHaveURL(/[/]handover[/]closed$/);
    expect((await api.from("care_logs").select("id").eq("household_id", home)).data).toHaveLength(0);
  } finally { await guest.close(); }
});
