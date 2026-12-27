import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { button, capture, expect, link, login, test } from "./support";

test("手机日历下载只包含时间，系统提醒必须登录且由本人设置", async ({ page, family, baseURL }) => {
  const account = await family();
  const { data: pet } = await account.api.from("pet_units").insert({
    household_id: account.home, name: "年糕", species: "犬", unit_type: "individual",
  }).select("id").single();
  await account.api.from("care_templates").insert({
    household_id: account.home, pet_unit_id: pet!.id, planned_time: "09:00", title: "每日喂食",
  });
  expect((await page.request.get("/api/care/reminders")).status()).toBe(401);
  await login(page, account);
  await link(page, "照护").click();
  await button(page, "照护提醒").click();
  await expect(page.getByRole("dialog")).not.toContainText("正在检查本机支持情况");
  await capture(page, "reminder-options");
  const fileReady = page.waitForEvent("download");
  await button(page, "下载日历提醒").click();
  const file = await fileReady;
  const body = await readFile(await file.path(), "utf8");
  expect(body).toContain("BEGIN:VALARM");
  expect(body).toContain("T010000Z");
  expect(body).not.toMatch(/年糕|每日喂食|@example.com/);
  await file.delete();
  await button(page, "关闭").click();
  const url = "/api/care/reminders";
  const headers = { origin: new URL(baseURL!).origin };
  expect((await page.request.post(url, { data: { action: "off" }, headers: { origin: "https://other.example" } })).status()).toBe(403);
  const settings = await (await page.request.get(url)).json();
  expect(settings.active).toBe(false);
  if (!settings.publicKey) return;
  const keys = { auth: randomBytes(16).toString("base64url"), p256dh: generateVAPIDKeys().publicKey };
  const data = { action: "on", start: "22:15", end: "07:15", subscription: { keys, endpoint: "https://invalid.example/test" } };
  expect((await page.request.post(url, { data, headers })).status()).toBe(400);
  data.subscription.endpoint = "https://web.push.apple.com/pet-local-test-" + account.uid;
  const on = await page.request.post(url, { data, headers });
  expect(on.status()).toBe(200);
  expect(await on.json()).toMatchObject({ active: true, start: "22:15", end: "07:15" });
  const readback = await (await page.request.get(url)).json();
  expect(readback.active).toBe(true);
  expect(JSON.stringify(readback)).not.toMatch(/p256dh|endpoint|auth_secret|pet-local-test/);
  const off = await page.request.post(url, { data: { action: "off" }, headers });
  expect((await off.json()).active).toBe(false);
});

test("服务工作线程在本机收到模拟推送事件后显示不含私密信息的通知", async ({ page, browserName, context, baseURL }) => {
  await page.goto("/login");
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest.short_name).toBe("PET");
  expect(manifest.display).toBe("standalone");
  if (browserName !== "chromium") {
    expect((await page.request.get("/pet-sw.js")).headers()["content-type"]).toContain("javascript");
    return;
  }
  await context.grantPermissions(["notifications"], { origin: baseURL });
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
      const row = event.registrations.find((r) => !r.isDeleted && r.scopeURL === baseURL + "/");
      if (row) resolve(row.registrationId);
    });
  });
  await cdp.send("ServiceWorker.enable");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/pet-sw.js");
    await navigator.serviceWorker.ready;
  });
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!, registrationId: await registration, data: "请勿展示这段内容",
  });
  await expect.poll(() => page.evaluate(async () => {
    const list = await (await navigator.serviceWorker.ready).getNotifications();
    return list.map((n) => [n.title, n.body]);
  })).toEqual([["PET · 照护时间", "今天还有照护安排没记，打开清单和家人核对一下。"]]);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    (await reg.getNotifications()).forEach((n) => n.close());
    await reg.unregister();
  });
});
