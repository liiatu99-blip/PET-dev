import { test } from "node:test";
import assert from "node:assert/strict";
import { ageLabel, ageParts, shiftMonths, validDay, weightChange, weightIn } from "@/lib/pets/growth";
import { beijingInstant, InputError, parseProfile, parseWeight } from "@/lib/pets/input";
import { grantState, includesWeekday, readSession } from "@/lib/handover/model";

function form(values: Record<string, string>) {
  const fields = new FormData();
  for (const [key, value] of Object.entries(values)) fields.set(key, value);
  return fields;
}

test("按自然日计算幼宠年龄、闰年生日和月底，估算年龄不显示假生日", () => {
  assert.equal(ageLabel("2026-12-26", "2026-12-26"), "今天出生");
  assert.equal(ageLabel("2026-12-01", "2026-12-26"), "25 天");
  assert.equal(ageLabel("2026-12-01", "2026-12-26", true), "不足 1 个月");
  assert.equal(ageLabel("2024-02-29", "2025-02-28"), "1 岁");
  assert.equal(ageLabel("2024-02-29", "2026-05-28", true), "约 2 岁 2 个月");
  assert.deepEqual(ageParts("2025-01-31", "2025-02-28"), { years: 0, months: 1 });
  assert.equal(shiftMonths("2024-03-31", -1), "2024-02-29");
  assert.equal(validDay("2025-02-29"), false);
  assert.equal(beijingInstant("2025-02-28T23:59"), "2025-02-28T23:59:00+08:00");
  assert.throws(() => beijingInstant("2026-01-02T24:00"), InputError);
});

test("个体、群体、环境不串填，保留估算基准，拒绝无效日期和年龄", () => {
  const pet = { unit_type: "individual", name: "栗子", species: "猫", current_habitat_id: "" };
  const basics = { ...pet, birth_date: "2024-02-20", arrived_on: "2024-03-01", sex: "female", neutered: "false" };
  const profile = parseProfile(form({ ...basics, age_mode: "estimate", age_years: "2" }));
  assert.equal("birth_date" in profile && profile.birth_date, basics.birth_date);
  assert.equal("neutered" in profile && profile.neutered, false);
  assert.deepEqual(profile.public_bio, { personality: [], size: "", play_styles: [], intro: "" });
  const group = parseProfile(form({ ...basics, unit_type: "group", group_size: "38" }));
  assert.equal("group_size" in group && group.group_size, 38);
  assert.equal("birth_date" in group, false);
  const tank = parseProfile(form({ ...basics, group_size: "5", unit_type: "habitat" }));
  assert.ok(!("group_size" in tank) && !("sex" in tank));
  const invalid: Record<string, string>[] = [{ birth_date: "2024-02-30" }, { arrived_on: "2024-02-01" },
    { age_mode: "estimate", age_months: "12" }, { sex: "x" }, { neutered: "1" },
    { unit_type: "group", group_size: "-1" }];
  for (const bad of invalid) {
    assert.throws(() => parseProfile(form({ ...basics, ...bad })), InputError);
  }
});

test("克和千克可换算，体重与相邻变化不引入浮点尾数", () => {
  assert.equal(weightIn(0.0001, "克", "千克"), 1e-7);
  assert.equal(weightIn(4.25, "kg", "克"), 4250);
  assert.equal(weightChange({ value_number: 4.28, unit_label: "千克" }, { value_number: 4210, unit_label: "克" }), "比上次重 70 克");
  assert.equal(weightChange({ value_number: 4, unit_label: "公斤" }, { value_number: 5.2, unit_label: "千克" }), "比上次轻 1.2 千克");
  assert.equal(weightChange({ value_number: 4, unit_label: "千克" }, { value_number: 4000, unit_label: "g" }), "与上次持平");
  for (const raw of ["0", "-1", "NaN", "1e6", "0.12345", "1000000000"]) {
    assert.throws(() => parseWeight(form({ weight: raw, weight_unit: "克" })), InputError);
  }
});

test("托管视图只返回许可字段，截止时刻立即失效，终止状态优先", () => {
  const until = "2026-12-26T12:00:00+08:00";
  const grant = { revoked_at: null, claimed_at: null, expires_at: until };
  assert.equal(grantState(grant, Date.parse(until) - 1), "待接收");
  assert.equal(grantState({ ...grant, claimed_at: until }, Date.parse(until)), "已到期");
  assert.equal(grantState({ ...grant, revoked_at: until }, Date.parse(until) + 1), "已撤销");
  const preview = { caregiver: "小夏", accepted: false, expires: until };
  const extra = { private_medical_notes: "私密", token: "凭据", avatar_url: "照片", birth_date: "生日" };
  assert.deepEqual(readSession({ ...preview, ...extra, tasks: [{}] }), preview);
  const task = { id: "食物", title: "吃饭", type: "boolean", cycle: "daily", time: null, done: null,
    own: 0, weekday: null, unit: null };
  const valid = { ...preview, accepted: true, pet: "栗子", species: "猫", unitType: "individual",
    day: "2026-12-26", instructions: null, tasks: [task] };
  assert.deepEqual(readSession({ ...valid, ...extra, tasks: [{ ...task, ...extra }] }), valid);
  assert.throws(() => readSession({ ...valid, tasks: [{ ...task, type: "invalid" }] }));
});

test("托管截止日按北京时间划分，跨周时只允许选择授权期间可做的任务", () => {
  const sunday = "2026-12-27";
  assert.equal(includesWeekday(1, sunday, "2026-12-28T00:00"), false);
  assert.equal(includesWeekday(1, sunday, "2026-12-28T00:01"), true);
  assert.equal(includesWeekday(7, sunday, "2026-12-27T16:30"), true);
  assert.equal(includesWeekday(6, sunday, "2027-01-01T23:59"), false);
});
