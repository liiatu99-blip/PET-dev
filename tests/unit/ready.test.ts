import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { calendarSlots, reminderCalendar } from "@/lib/care/calendar";
import { firstPlan, parseFirst } from "@/lib/care/first";
import { deliverBatch, deliverOne, isPushURL, parseDevice } from "@/lib/care/push";
import type { CareTemplate } from "@/lib/pets/model";
import type { Database } from "@/types/database";

test("首档只接受推荐任务的序号和时间，伪造内容和重复任务不能混入", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: " 灯鱼群 ", unit_type: "group", category: "水族",
    "time-0": "09:45", task: "0", title: "伪造", private_medical_notes: "病历", household_id: "别的家庭" })) form.set(key, value);
  const parsed = parseFirst(form);
  assert.equal(parsed.p_name, "灯鱼群");
  assert.deepEqual(parsed.p_tasks, [{ title: "周六换水", field_type: "number", unit_label: "升",
    schedule_cron: "weekly", weekday: 6, planned_time: "09:45" }]);
  assert.doesNotMatch(JSON.stringify(parsed), /伪造|病历|别的家庭/);
  form.append("task", "0");
  assert.throws(() => parseFirst(form));
  form.set("task", "9");
  assert.throws(() => parseFirst(form));
  form.set("task", "0");
  form.set("time-0", "24:00");
  assert.throws(() => parseFirst(form));
});

test("首次分餐保持非喂食安排，犬默认早晚，水族独立喂食，拒绝重复和伪造时段", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: "年糕", unit_type: "individual", category: "猫", meals: "3",
    "time-0": "07:40", "time-1": "12:30", "time-2": "19:40", title: "加餐", unit_label: "千克" })) form.set(key, value);
  for (const key of ["0", "1", "2"]) form.append("task", key);
  const { p_tasks } = parseFirst(form);
  assert.deepEqual(p_tasks.map((t) => [t.title, t.planned_time, t.unit_label, t.schedule_cron]), [
    ["早上喂粮", "07:40", "克", "daily"], ["中午喂粮", "12:30", "克", "daily"], ["晚上喂粮", "19:40", "克", "daily"],
  ]);
  assert.equal(firstPlan("犬", "individual").meals, 2);
  assert.equal(firstPlan("犬", "individual", 1).tasks[1].planned_time, "19:00");
  assert.equal(firstPlan("猫", "individual", 2).tasks[2].title, "铲屎");
  assert.deepEqual(firstPlan("水族", "group", 2).tasks.map((t) => [t.title, t.field_type]),
    [["周六换水", "number"], ["早上喂食", "boolean"], ["晚上喂食", "boolean"]]);
  form.set("time-1", "07:40");
  assert.throws(() => parseFirst(form), /不同的时间/);
  form.delete("time-1");
  assert.throws(() => parseFirst(form), /不同的时间/);
  form.set("meals", "4");
  assert.throws(() => parseFirst(form), /喂食次数/);
  form.set("meals", "2");
  form.set("unit_type", "habitat");
  assert.throws(() => parseFirst(form), /喂食次数/);
  form.set("unit_type", "individual");
  form.set("category", "小宠");
  assert.throws(() => parseFirst(form), /喂食次数/);
});

test("日历按北京时间跨日、跨周，合并重合任务且不把用户信息写进日历", () => {
  const daily: CareTemplate = { id: "private-id", is_active: true, planned_time: "00:10:00", household_id: "家庭",
    pet_unit_id: "宠物", title: "敏感记录\r\nATTENDEE:example", schedule_cron: "daily", field_type: "boolean",
    weekday: null, unit_label: null, tracks_weight: false, created_at: null, revision: "r" };
  const slots = calendarSlots([daily, daily, { ...daily, schedule_cron: "weekly", weekday: 7 },
    { ...daily, planned_time: "07:30", schedule_cron: "weekly", weekday: 6 },
    { ...daily, planned_time: "12:00", schedule_cron: "weekly" },
    { ...daily, planned_time: "12:15", is_active: false }, { ...daily, planned_time: null },
    { ...daily, planned_time: "10:45", schedule_cron: "custom" }]);
  assert.equal(slots.length, 2);
  const ics = reminderCalendar(slots, new Date("2026-12-26T23:59:00+08:00"));
  assert.match(ics, /DTSTART:20261226T161000Z/);
  assert.match(ics, /DTSTART:20270101T233000Z/);
  assert.match(ics, /RRULE:FREQ=WEEKLY/);
  assert.equal(ics.split("TRIGGER:PT0S").length, 3);
  assert.doesNotMatch(ics, /private-id|家庭|宠物|敏感|ATTENDEE|(\r?\n){2}/);
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
});

test("通知仅允许浏览器供应商的 HTTPS 地址，失效清理，暂时失败保留重试", async () => {
  const vapidDetails = { ...generateVAPIDKeys(), subject: "mailto:pet@example.test" };
  const item = { device: "device", slot: "slot", p256dh: generateVAPIDKeys().publicKey,
    auth_secret: randomBytes(16).toString("base64url"), endpoint: "https://fcm.googleapis.com/fcm/send/demo:test" };
  assert.ok(isPushURL("https://web.push.apple.com/test"));
  assert.ok(isPushURL("https://updates.push.services.mozilla.com/wpush/v2/demo"));
  assert.ok(isPushURL(item.endpoint));
  for (const url of ["http://127.0.0.1/local", "https://invalid.example/message", "https://web.push.apple.com:444/test",
    "http://web.push.apple.com/test", "https://invalid.example@web.push.apple.com/abc", "https://web.push.apple.com.invalid.example/test"]) {
    assert.equal(isPushURL(url), false);
  }
  assert.equal(parseDevice({ endpoint: item.endpoint, keys: {} }), null);
  const status = await deliverOne(item, async (target) => {
    const request = generateRequestDetails(target, "PET", { vapidDetails, TTL: 180 });
    assert.equal(request.endpoint, item.endpoint);
    assert.ok(request.body);
  });
  assert.equal(status, "sent");
  assert.equal(await deliverOne(item, async () => { throw { statusCode: 410 }; }), "gone");
  assert.equal(await deliverOne(item, async () => { throw { statusCode: 503 }; }), "retry");
  let asked = false;
  assert.equal(await deliverOne({ ...item, endpoint: "https://bad.example/" }, async () => { asked = true; }), "gone");
  assert.equal(asked, false);
});

test("首台提醒回执失败仍处理本轮全部 40 台设备，最后才报告失败", async () => {
  const devices = Array.from({ length: 40 }, (_, i) => ({
    device: String(i), slot: "2026-12-29T18:00:00", endpoint: "https://web.push.apple.com/test-" + i,
    p256dh: "a".repeat(87), auth_secret: "b".repeat(22),
  }));
  const sent: string[] = [];
  const receipts = new Map<string, boolean>();
  const db = createClient<Database>("http://127.0.0.1", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      if (String(url).endsWith("/claim_pet_reminders")) return Response.json(devices);
      const { p_device, p_gone } = JSON.parse(String(init?.body));
      receipts.set(p_device, p_gone);
      if (p_device === "0") return Response.json({ message: "模拟回执写入失败" }, { status: 400 });
      return new Response(null, { status: 204 });
    } },
  });
  await assert.rejects(deliverBatch(db, async ({ endpoint }) => {
    sent.push(endpoint);
    if (endpoint === devices[30].endpoint) throw { statusCode: 410 };
    if (endpoint === devices[31].endpoint) throw { statusCode: 503 };
  }), /确认发送结果/);
  assert.equal(sent.length, devices.length);
  assert.deepEqual(new Set(sent), new Set(devices.map((d) => d.endpoint)));
  assert.equal(receipts.size, 39);
  assert.equal(receipts.get("30"), true);
  assert.equal(receipts.has("31"), false);
  assert.equal(receipts.get("39"), false);
});
