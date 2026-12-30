import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { dailyPlan, dayOfWeek, quietNow, shanghaiTime } from "@/lib/care/plan";
import { parseCare } from "@/lib/care/parse";
import { homeReminders } from "@/lib/care/snooze";
import { InputError } from "@/lib/pets/input";
import { timeline, trends, type CareLog } from "@/lib/pets/history";
import type { CareTemplate } from "@/lib/pets/model";

const task: CareTemplate = {
  id: "planned", household_id: "home", pet_unit_id: "fish", title: "水温", field_type: "number",
  tracks_weight: false, unit_label: "°C", is_active: true, schedule_cron: "daily", weekday: null, planned_time: null,
  revision: "version", created_at: null,
};
const record: CareLog = {
  id: "log", template_id: "planned", pet_unit_id: "fish", task_date: "2026-12-26", habitat_snapshot_id: "old",
  habitat_name: "小鱼缸", template_title: "水温", record_type: "number", unit_label: "°C", value_number: 0,
  value_text: null, created_at: "2026-12-26T09:30:00+08:00", logged_at: "2026-12-26T09:30:00+08:00",
  executor_user_id: "guest", executor_name: "小夏", on_demand: false, measurement: null, handover_grant_id: null, voided_at: null, superseded_by: null,
};

test("北京时间划日，周日为 7，支持跨午夜与白天免打扰", () => {
  const before = shanghaiTime(new Date("2026-12-26T15:59:59Z"));
  const after = shanghaiTime(new Date("2026-12-26T16:00:00Z"));
  assert.deepEqual(before, { day: "2026-12-26", time: "23:59" });
  assert.deepEqual(after, { day: "2026-12-27", time: "00:00" });
  assert.equal(dayOfWeek(before.day), 6);
  assert.equal(dayOfWeek(after.day), 7);
  for (const value of ["00:00", "22:00", "06:59"]) assert.ok(quietNow(value, "22:00", "07:00"));
  for (const value of ["13:20", "07:00", "21:59"]) assert.ok(!quietNow(value, "22:00", "07:00"));
  assert.ok(quietNow("12:30", "12:00", "13:00"));
});

test("周计划、按需、停用、旧周模板、撤销和多对象互不干扰，昨日完成不占今日", () => {
  const templates = [task,
    { ...task, id: "weekend", weekday: 6, schedule_cron: "weekly" },
    { ...task, id: "unknown", schedule_cron: "weekly" },
    { ...task, id: "inactive", is_active: false },
    { ...task, id: "rabbit", pet_unit_id: "rabbit", planned_time: "08:00:00" },
    { ...task, id: "free", schedule_cron: "custom" },
  ];
  const logs = [record, { ...record, template_id: "free", on_demand: true }];
  const scope = dailyPlan(record.task_date, templates, logs, "fish");
  assert.equal(scope.total, 2);
  assert.equal(scope.finished, 1);
  assert.equal(scope.unplanned[0].id, "unknown");
  assert.deepEqual(scope.pending.map((item) => item.id), ["weekend"]);
  assert.deepEqual(scope.custom.map((item) => item.id), ["free"]);
  assert.deepEqual(dailyPlan("2026-12-27", templates, logs, "").pending.map((item) => item.id), ["rabbit", "planned"]);
  assert.equal(dailyPlan(record.task_date, templates, [{ ...record, voided_at: record.created_at }], "").finished, 0);
});

test("按需加餐改成每日晚饭后，保留加餐记录，只有同模板有效计划记录可完成晚饭", () => {
  const dinner = { ...task, title: "晚饭" };
  const snack = { ...record, id: "snack", on_demand: true, template_title: "加餐" };
  const logs = [snack, { ...record, id: "void", voided_at: record.logged_at }];
  for (const focus of ["", "fish"]) {
    const before = dailyPlan(record.task_date, [dinner], logs, focus);
    assert.deepEqual(before.pending, [dinner]);
    assert.deepEqual(before.completed, [snack]);
    assert.equal(before.finished, 0);
    const after = dailyPlan(record.task_date, [dinner], [...logs, record], focus);
    assert.equal(after.finished, 1);
    assert.equal(after.completed.length, 2);
  }
});

test("全家提醒只推迟选中的一项，跨宠、同一时段、跨日、配置变更互相独立", () => {
  const a = { ...task, planned_time: "07:00:00" };
  const b = { ...a, id: "next", pet_unit_id: "cat" };
  const list = [a, b, { ...task, id: "late", planned_time: "18:00" }, { ...task, id: "no-time" }];
  const day = record.task_date;
  const first = homeReminders(list, day, "07:00", "invalid");
  assert.deepEqual(first.due, [a, b]);
  const raw = first.snooze(a);
  assert.doesNotMatch(raw, /水温|fish/);
  const second = homeReminders(list, day, "07:01", raw);
  assert.deepEqual(second.due, [b]);
  const both = second.snooze(b);
  assert.deepEqual(homeReminders(list, day, "07:14", both).due, []);
  assert.deepEqual(homeReminders(list, day, "07:15", both).due, [a]);
  assert.deepEqual(homeReminders(list, day, "07:16", both).due, [a, b]);
  assert.equal(homeReminders([{ ...a, revision: "new" }], day, "07:03", raw).due.length, 1);
  const night = { ...a, planned_time: "00:00" };
  const late = homeReminders([night], day, "23:57", null).snooze(night);
  assert.deepEqual(homeReminders([night], "2026-12-27", "00:01", late).due, [night]);
});

test("更正留痕，历史保留旧名称，单位改变不混画，零值有效", () => {
  const old = { ...record, id: "first", superseded_by: record.id, voided_at: record.created_at, value_number: 23 };
  const updated = { ...task, title: "测温", unit_label: "°F" };
  const logs = [old, record, { ...record, unit_label: "°F", id: "next", value_number: 32 }];
  const events = timeline(logs, [], [updated], [{ id: "old", name: "已改名" }]);
  const first = events.find((item) => item.id === record.id);
  assert.equal(first?.snapshot, "小鱼缸");
  assert.equal(first?.title, "水温 0 °C");
  assert.equal(first?.kind === "log" && first.change, "更正后");
  assert.deepEqual(trends(logs, [updated]).map((s) => [s.unit, s.points.map((p) => p.value)]), [["°F",[32]],["°C",[0]]]);
});

test("服务端忽略伪造身份和环境，验证日期、数值和请求标识", () => {
  function parse(overrides: Record<string, string> = {}) {
    const data = new FormData();
    for (const [k, v] of Object.entries({ template: randomUUID(), revision: randomUUID(), request: randomUUID(),
      day: "2026-12-26", time: "08:00", value: "0", action: "backfill", kind: "number",
      executor_user_id: randomUUID(), habitat_snapshot_id: randomUUID(), household_id: "other", ...overrides })) data.set(k, v);
    return parseCare(data, "home", "pet");
  }
  assert.equal(parse().p_home, "home");
  assert.equal(parse().p_occurred, "2026-12-26T08:00:00+08:00");
  assert.ok(!("executor_user_id" in parse()));
  assert.ok(!("habitat_snapshot_id" in parse()));
  assert.equal(parse({ value: "-0.0001" }).p_value, "-0.0001");
  const invalids: Record<string, string>[] = [{ day: "2026-02-29" }, { time: "25:01" }, { value: "NaN" }, { value: "1e3" },
    { value: " " }, { value: "  ", kind: "text" }, { action: "patch" }, { request: "no" }];
  for (const invalid of invalids) {
    assert.throws(() => parse(invalid), InputError);
  }
});

test("同一天数次观察按实际时间排序，数值曲线可分辨各次时间", () => {
  const morning = { ...record, id: "a", on_demand: true, value_number: 8 };
  const noon = { ...record, id: "b", on_demand: true, value_number: 18, created_at: "2026-12-26T04:00:00Z" };
  const points = trends([noon, morning], [task])[0].points;
  assert.deepEqual(points.map((p) => [p.date, p.value]), [["2026-12-26 09:30", 8], ["2026-12-26 12:00", 18]]);
});

test("同日按需和计划互换，趋势按发生时刻连线，两点都显示北京时间", () => {
  const water = { ...task, title: "饮水", unit_label: "毫升" };
  const reading = { ...record, template_title: water.title, unit_label: water.unit_label };
  for (const firstCustom of [true, false]) {
    const am = { ...reading, id: "am", on_demand: firstCustom, created_at: "2026-12-26T00:00:00Z", value_number: 20 };
    const pm = { ...reading, id: "pm", on_demand: !firstCustom, created_at: "2026-12-26T19:00:00+08:00", value_number: 80 };
    const replaced = { ...pm, id: "old", voided_at: pm.created_at, superseded_by: pm.id, value_number: 100 };
    const [line] = trends([pm, replaced, am], [{ ...water, schedule_cron: firstCustom ? "daily" : "custom" }]);
    assert.deepEqual(line.points, [{ date: "2026-12-26 08:00", value: 20 }, { date: "2026-12-26 19:00", value: 80 }]);
  }
});

test("无时刻按北京时间零点，完全同时按录入时间和编号稳定排序", () => {
  const early = { ...record, id: "early", created_at: null, logged_at: null, value_number: 1 };
  const same = { ...record, created_at: "2026-12-25T17:00:00Z", logged_at: "2026-12-26T01:04:00+08:00", on_demand: true };
  const a = { ...same, id: "a", value_number: 4 };
  const b = { ...same, id: "b", created_at: "2026-12-26T01:00:00+08:00", value_number: 3 };
  const prior = { ...same, id: "0", logged_at: null, value_number: 2 };
  assert.deepEqual(trends([a, early, prior, b], [task])[0].points.map((p) => p.value), [1, 2, 3, 4]);
});

test("同一分钟连续称重，以实际先后排序，跨单位换算并排除撤销记录和普通喂食", () => {
  const a: CareLog = { ...record, template_id: null, measurement: "weight", unit_label: "千克",
    template_title: "体重", created_at: "2026-12-26T09:30:28+08:00", value_number: 4.28 };
  const b = { ...a, id: "b", value_number: 4330, unit_label: "克", created_at: "2026-12-26T09:30:32+08:00" };
  const series = trends([b, { ...a, id: "void", voided_at: a.created_at }, a, record], [task]);
  assert.equal(series[0].unit, "克");
  assert.deepEqual(series[0].points.map((p) => p.value), [4280, 4330]);
  assert.equal(series[1].points.length, 1);
});
