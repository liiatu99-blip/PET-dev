import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { field, habitatId, InputError, parseProfile, parseTemplate } from "@/lib/pets/input";
import {
  avatarIndex, memberCounts, readBio, readMedicalNotes, recommendations,
  type CareTemplate, type PetSummary,
} from "@/lib/pets/model";
import { displayTime, timeline, trends, type CareLog, type Transfer } from "@/lib/pets/history";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const input = { name: " 灯鱼群 ", species: "水族", unit_type: "group", current_habitat_id: "" };

test("建档时将公开字段、私密备注隔离，忽略伪造的对象和家庭字段", () => {
  const parsed = parseProfile(form({
    ...input, personality: "活泼、好奇，活泼", play_styles: "躲藏, 群游", intro: "爱吃",
    size: "小", allergies: "私密1", medical: "私密2", feeding: "私密3",
    public_bio: '{"private_medical_notes":"私密4"}', household_id: "其他家庭",
  }));
  assert.equal(parsed.name, "灯鱼群");
  assert.equal("household_id" in parsed, false);
  assert.deepEqual(parsed.public_bio, { personality: ["活泼", "好奇"], size: "小", play_styles: ["躲藏", "群游"], intro: "爱吃" });
  assert.deepEqual(readMedicalNotes(parsed.private_medical_notes), { allergies: "私密1", medical: "私密2", feeding: "私密3" });
  assert.equal(readBio(parsed.public_bio).play_styles, "躲藏、群游");
  assert.equal(readMedicalNotes("原有备注").medical, "原有备注");
  assert.equal(parseProfile(form(input)).private_medical_notes, null);
});

test("拒绝无效表单，明确区分不绑定和遗漏环境参数", () => {
  for (const bad of [{ name: "　" }, { species: "" }, { unit_type: "toString" }, { current_habitat_id: "bad" }]) {
    assert.throws(() => parseProfile(form({ ...input, ...bad })), InputError);
  }
  assert.throws(() => habitatId(new FormData(), "to_habitat_id"), InputError);
  const id = randomUUID();
  assert.equal(habitatId(form({ to_habitat_id: id }), "to_habitat_id"), id);
  assert.equal(habitatId(form({ to_habitat_id: "" }), "to_habitat_id"), null);
  assert.throws(() => field(form({ note: "字".repeat(501) }), "note", 500, "备注"), InputError);
  assert.equal(parseProfile(form({ ...input, unit_type: "habitat", current_habitat_id: "bad" })).current_habitat_id, null);
});

test("计数按所在环境区分个体、群体，不把环境自身算成成员", () => {
  const member = (id: string, unit_type: PetSummary["unit_type"], current_habitat_id: string | null) =>
    ({ id, unit_type, current_habitat_id, species: "鱼", avatar_url: null, name: id });
  const counts = memberCounts([member("1", "group", "A"), member("2", "individual", "A"),
    member("3", "group", null), member("4", "habitat", "A"), member("5", "individual", "B")]);
  assert.deepEqual([...counts], [["A", 2], ["B", 1]]);
  assert.notEqual(avatarIndex("group", "水族"), avatarIndex("habitat", "水族"));
});

test("模板限定三种类型和周期，切换非数值时清除旧单位", () => {
  const data = { title: " 喂粮 ", field_type: "number", unit_label: " 克 ", schedule_cron: "weekly", weekday: "5", planned_time: "08:30" };
  assert.deepEqual(parseTemplate(form(data)), { ...data, title: "喂粮", unit_label: "克", weekday: 5 });
  for (const type of ["boolean", "text"]) {
    assert.equal(parseTemplate(form({ ...data, field_type: type })).unit_label, null);
  }
  for (const value of [{ title: "  " }, { weekday: "" }, { weekday: "8" }, { planned_time: "24:01" }, { schedule_cron: "monthly" }, { field_type: "__proto__" }]) {
    assert.throws(() => parseTemplate(form({ ...data, ...value })), InputError);
  }
});

test("常用模板按物种推荐，允许自定义物种", () => {
  assert.deepEqual(recommendations("犬").map((i) => i.unit_label), ["克", "克", "分钟"]);
  assert.equal(recommendations("布偶猫")[1].field_type, "boolean");
  assert.deepEqual(recommendations("灯鱼")[0],
    { title: "周六换水", unit_label: "升", field_type: "number", schedule_cron: "weekly", weekday: 6, planned_time: null });
  for (const species of ["爬宠", "鸟类"]) {
    assert.deepEqual(recommendations(species).map((i) => i.unit_label), ["°C", "%", null]);
  }
  assert.ok(recommendations("蜜袋鼯").length > 0);
});

const templates: CareTemplate[] = [
  { id: "a", title: "喂粮", field_type: "number", unit_label: "克", schedule_cron: "daily", is_active: false,
    tracks_weight: false, weekday: null, planned_time: null, revision: "x", created_at: null, household_id: "home", pet_unit_id: "pet" },
];
templates.push({ ...templates[0], id: "b", title: "换水量", unit_label: "升" },
  { ...templates[0], id: "c", field_type: "boolean", title: "清洁", unit_label: null });

function log(date: string, tank: string | null, value: number | null, template: string | null = "a"): CareLog {
  return {
    id: date + template, task_date: date, created_at: date + "T10:00:00+08:00",
    pet_unit_id: "pet", executor_user_id: "a", template_title: null, unit_label: null, habitat_name: null,
    record_type: null, voided_at: null, superseded_by: null, logged_at: null, on_demand: false, measurement: null, handover_grant_id: null,
    executor_name: "测试", habitat_snapshot_id: tank, template_id: template, value_number: value, value_text: null,
  };
}

test("统一时间线依快照还原旧缸和新缸，缺失的快照不根据当前位置猜测", () => {
  const moves: Transfer[] = [{ id: "m", transferred_at: "2026-03-02T03:00:00Z",
    from_habitat_id: "old", to_habitat_id: "new", note: "换缸" }];
  const entries = timeline([log("2026-03-02", "old", 0), log("2026-03-03", "new", 3),
    log("2026-03-01", null, null, null)], moves, templates,
    [{ id: "old", name: "旧鱼缸" }, { id: "new", name: "新鱼缸" }]);
  assert.deepEqual(entries.map((row) => row.snapshot), ["新鱼缸", null, "旧鱼缸", "未记录"]);
  assert.equal(entries[1].title, "旧鱼缸 → 新鱼缸");
  assert.equal(entries[2].title, "喂粮 0 克");
  assert.equal(entries[3].title, "照护记录 已完成");
  assert.match(displayTime(entries[1].at), /2026-03-02 11:00/);
});

test("趋势按模板分组和日期升序，保留停用模板与零值，排除空值和布尔模板", () => {
  const data = trends([log("2026-01-03", "new", 9), log("2026-01-01", "old", 0),
    log("2026-01-02", "old", null), log("2026-01-01", "old", 7, "b"), log("2026-02-01", "old", 77, "c")], templates);
  assert.deepEqual(data.map((t) => t.points.map((p) => p.value)), [[0, 9], [7]]);
  assert.deepEqual(trends([], []), []);
});
