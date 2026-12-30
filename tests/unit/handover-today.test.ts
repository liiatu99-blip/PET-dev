import { test } from "node:test";
import assert from "node:assert/strict";
import { hasToday } from "@/lib/handover/model";
import { summarizeToday } from "@/lib/handover/summary";

const stamp = (time: string) => "2028-02-29T" + time + "+08:00";
const base: Parameters<typeof summarizeToday>[0] = {
  as_of: stamp("17:59:50"), pet_name: "年糕", caregiver_name: "小夏", expires_at: stamp("18:00:00"),
  claimed_at: stamp("10:00:00"), revoked_at: null, changed: [],
  recent_title: null, recent_at: null, recent_extra: null, recent_amount: null, recent_unit: null, plans: [],
};
const meal = { title: "晚饭", time: "19:00", scope: "shared", by: null, at: null, amount: null, unit: null,
  preparing: null, until: null, latest: false };

test("交接仅开放给与今天有交集的托管，零点截止或更早撤销时不显示", () => {
  const grant = { created_at: "2028-02-27T17:00:00Z", expires_at: stamp("00:00:00"), revoked_at: null };
  const now = Date.parse(stamp("12:00:00"));
  assert.equal(hasToday(grant, now), false);
  assert.equal(hasToday({ ...grant, expires_at: stamp("00:00:01") }, now), true);
  assert.equal(hasToday({ ...grant, expires_at: stamp("15:00:00"), revoked_at: "2028-02-28T15:59:59.999Z" }, now), false);
  assert.equal(hasToday({ ...grant, expires_at: stamp("13:00:00"), created_at: stamp("12:00:01") }, now), false);
  assert.equal(hasToday({ ...grant, expires_at: stamp("23:59:59") }, Date.parse("2028-02-29T16:00:00Z")), false);
});

test("按北京时间取最早待核对项，区分接收前、授权内、截止点、范围外和未定时间", () => {
  const view = summarizeToday({ ...base, plans: [
    meal, { ...meal, time: "18:00" }, { ...meal, time: "10:00" }, { ...meal, time: "09:59" },
    { ...meal, scope: "home", time: null }, { ...meal, scope: "changed", time: "12:00" },
  ] });
  assert.deepEqual(view.timed.map((t) => t.time), ["09:59", "10:00", "12:00", "18:00", "19:00"]);
  assert.match(view.timed[0].note, /接收前/);
  assert.match(view.timed[1].note, /和朋友核对/);
  assert.match(view.timed[2].note, /已调整/);
  assert.match(view.timed[3].note, /结束后/);
  assert.match(view.timed[4].note, /结束后/);
  assert.match(view.flexible[0].note, /未授权/);
  assert.equal(view.recheckAfter, 10000);
  assert.equal(view.status, "托管中");
});

test("撤销或从未接收不能交给朋友，托管到期与接手到时分别核对", () => {
  const waiting = summarizeToday({ ...base, claimed_at: null, plans: [meal] });
  assert.match(waiting.timed[0].note, /未接收/);
  assert.equal(waiting.recent, null);
  const closed = summarizeToday({ ...base, revoked_at: stamp("17:00:00"), plans: [meal] });
  assert.equal(closed.cutoff, "17:00");
  assert.match(closed.timed[0].note, /撤销/);
  const expired = summarizeToday({ ...base, as_of: stamp("18:00:00"), claimed_at: null });
  assert.equal(expired.status, "已到期 · 未接收");
  const active = summarizeToday({ ...base, plans: [{ ...meal, preparing: "小林", until: stamp("17:59:52") }] });
  assert.match(active.timed[0].claim!, /小林正在准备/);
  assert.equal(active.recheckAfter, 2000);
  const ended = summarizeToday({ ...base, plans: [{ ...meal, until: stamp("17:59:49") }] });
  assert.match(ended.timed[0].claim!, /超时/);
  assert.equal(ended.family.length, 0);
});

test("小结按来源和实际发生时间展示，只读投影不带额外字段，跨日重新核对", () => {
  const details = summarizeToday({
    ...base, as_of: "2028-02-29T15:59:58.500Z", expires_at: "2028-03-01T16:00:00Z",
    recent_title: "食欲", recent_at: stamp("21:00:00"), recent_extra: true,
    plans: [
      { ...meal, by: "family", at: stamp("13:07:00"), title: "午饭" },
      { ...meal, by: "family", at: stamp("19:09:00"), value_text: "不应透传" },
      { ...meal, by: "friend", at: stamp("12:20:00"), title: "换水", amount: 0, unit: "毫升" },
      { ...meal, by: "other", at: null, title: "梳毛" },
    ],
  });
  assert.equal(details.recheckAfter, 1500);
  assert.equal(details.recent, "21:00 食欲 （随手记）");
  assert.deepEqual(details.timed, []);
  assert.deepEqual(details.family, [{ title: "晚饭", time: "19:09" }, { title: "午饭", time: "13:07" }]);
  assert.deepEqual(details.friend, [{ title: "换水 · 0 毫升", time: "12:20" }]);
  assert.deepEqual(details.other, [{ title: "梳毛", time: "" }]);
  assert.ok(!JSON.stringify(details).includes("不应透传"));
  assert.throws(() => summarizeToday({ ...base, plans: [{ ...meal, by: "unknown" }] }));
  assert.throws(() => summarizeToday({ ...base, plans: [{ ...meal, time: "24:00" }] }));
});

test("最近回执只展示一次，同名同量同分钟的另一笔仍然保留", () => {
  const water = { ...meal, by: "friend", title: "换水", amount: 160, unit: "毫升", at: stamp("11:00:00") };
  const s = summarizeToday({ ...base, recent_title: "换水", recent_at: water.at, recent_amount: 160,
    recent_unit: "毫升", recent_extra: false, plans: [water, { ...water, latest: true }] });
  assert.equal(s.recent, "11:00 换水 · 160 毫升");
  assert.deepEqual(s.friend, [{ time: "11:00", title: "换水 · 160 毫升" }]);
  assert.equal(s.completed, 2);
});
