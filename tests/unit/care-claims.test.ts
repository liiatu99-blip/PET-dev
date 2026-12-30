import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { careTeam, claimDeadline, claimLabel, currentClaims } from "@/lib/care/claims";
import { claimArgs } from "@/lib/care/parse";
import { dailyPlan } from "@/lib/care/plan";
import { homeReminders } from "@/lib/care/snooze";
import { InputError } from "@/lib/pets/input";
import type { CareTemplate } from "@/lib/pets/model";

const day = "2028-02-29";
const before = Date.parse(day + "T23:58:00+08:00");
const midnight = Date.parse("2028-03-01T00:00:00+08:00");
const task: CareTemplate = {
  household_id: randomUUID(), pet_unit_id: randomUUID(), title: "晚饭", id: randomUUID(), revision: randomUUID(),
  field_type: "boolean", unit_label: null, tracks_weight: false, weekday: 2, planned_time: "19:00",
  schedule_cron: "weekly", is_active: true, created_at: null,
};
const mark = { claim_id: randomUUID(), template_id: task.id, template_revision: task.revision, expires_at: "2028-02-29T16:00:00Z" };
const a = { user_id: randomUUID(), display_name: null, role: "owner" as const, care_claims: [] };
const b = { user_id: randomUUID(), display_name: "小夏", role: "member" as const, care_claims: [mark] };

test("接手只投影家庭称呼，到北京时间零点精确失效，不留前一位的名字", () => {
  assert.deepEqual(careTeam([b], b.user_id, before), { shared: false, claims: [] });
  const team = careTeam([a, b], a.user_id, before);
  assert.equal(claimLabel(team.claims[0]), "小夏正在准备 · 零点前有效");
  assert.equal(claimDeadline(team, before), 120000);
  assert.equal(JSON.stringify(team).includes(b.user_id), false);
  const mine = careTeam([a, b], b.user_id, midnight - 1).claims[0];
  assert.ok(mine.mine);
  assert.equal(mine.preparing, "你");
  const ended = careTeam([a, b], b.user_id, midnight);
  assert.equal(ended.claims[0].preparing, null);
  assert.equal(ended.claims[0].mine, false);
  assert.equal(claimDeadline(ended, midnight), undefined);
  assert.equal(JSON.stringify(ended).includes("小夏"), false);
});

test("按家庭中最早仍有效的截止点核对，使用北京时间且不受浏览器时区影响", () => {
  const more = { ...mark, template_id: randomUUID(), expires_at: "2028-02-29T15:59:05Z" };
  const expired = { ...mark, template_id: randomUUID(), expires_at: "2028-02-29T15:57:50Z" };
  const team = careTeam([{ ...a, care_claims: [expired, more] }, b], b.user_id, before);
  assert.equal(claimDeadline(team, before), 65000);
  assert.equal(claimLabel(team.claims[1]), "户主正在准备 · 23:59前有效");
  assert.equal(claimDeadline(null, before), undefined);
});

test("接手不抵扣待办或提醒，旧版本、其他星期、按需和停用任务没有接手状态", () => {
  const team = careTeam([a, b], a.user_id, before);
  const plan = dailyPlan(day, [task], [], "");
  assert.equal(plan.finished, 0);
  assert.equal(currentClaims(team, plan.pending, day).get(task.id)?.claim_id, mark.claim_id);
  assert.equal(homeReminders(plan.pending, day, "23:58", null).due.length, 1);
  for (const edit of [{ revision: randomUUID() }, { weekday: 1 }, { schedule_cron: "custom" }, { is_active: false }]) {
    assert.equal(currentClaims(team, [{ ...task, ...edit }], day).size, 0);
  }
});

test("旧家庭、旧账号、无效日期和没有原编号的交回都在请求入口拦截", () => {
  const form = new FormData();
  const home = task.household_id!;
  const fields = { expected_home: home, expected_user: a.user_id, template: task.id, revision: task.revision,
    day, action: "claim", claimed_by: b.user_id, expires_at: "2099-01-01" };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const read = () => claimArgs(form, home, a.user_id);
  assert.deepEqual(read(), { p_home: home, p_template: task.id, p_revision: task.revision,
    p_action: "claim", p_day: day, p_previous: null });
  for (const [key, value] of [["expected_user", b.user_id], ["expected_home", randomUUID()], ["day", "2028-02-30"],
    ["revision", ""], ["template", "x"], ["action", "release"], ["action", "assign"], ["previous", "x"]] as const) {
    form.set(key, value);
    assert.throws(read, (e) => e instanceof InputError && e.status === (key.startsWith("expected") ? 409 : 400));
    form.delete(key);
    if (key !== "previous") form.set(key, fields[key]);
  }
  form.set("action", "release");
  form.set("previous", mark.claim_id);
  assert.equal(read().p_previous, mark.claim_id);
});
