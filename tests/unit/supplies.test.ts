import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { due, inquiry, priceText, reminderDate, reminderDays, supplyArgs } from "@/lib/supplies/model";
import { shanghaiTime } from "@/lib/care/plan";

test("补货输入以分保存，空白不等于免费，账号与家庭变更后拒绝旧表单", () => {
  const home = randomUUID(), user = randomUUID();
  const prepare = (price: string, days: string) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ home, user, price, days, action: "stock", name: " 猫砂 ", spec: " 2 袋 ",
      bought_by: "别的账号", need_on: "2020-03-01" })) form.set(k, v);
    return form;
  };
  const base = { p_home: home, p_action: "stock", p_name: "猫砂", p_spec: "2 袋" };
  assert.deepEqual(supplyArgs(prepare("８０.０９", "３０"), home, user),
    { args: { ...base, p_price_fen: 8009, p_days: 30 } });
  assert.deepEqual(supplyArgs(prepare("", ""), home, user), { args: base });
  assert.deepEqual(supplyArgs(prepare("0", "365"), home, user), { args: { ...base, p_price_fen: 0, p_days: 365 } });
  for (const price of ["0.001", "-3", "1e2", "100000", "8元", "NaN"]) {
    assert.ok("error" in supplyArgs(prepare(price, "7"), home, user));
  }
  for (const days of ["-1", "366", "0", "1.5"]) assert.ok("error" in supplyArgs(prepare("", days), home, user));
  assert.ok("error" in supplyArgs(prepare("", ""), randomUUID(), user));
  assert.ok("error" in supplyArgs(prepare("", ""), home, randomUUID()));
  assert.equal(priceText(2901), "29.01");
});

test("补货跨北京时间零点才进入待买，关闭提醒则不进入", () => {
  const item = { need_on: "2027-01-01" };
  assert.equal(due(item, shanghaiTime(new Date("2026-12-31T15:59:59Z")).day), false);
  assert.equal(due(item, shanghaiTime(new Date("2026-12-31T16:00:00Z")).day), true);
  assert.equal(due(item, "2027-01-03"), true);
  assert.equal(reminderDays(item, "2026-12-12"), 20);
  assert.equal(reminderDate("2026-12-12", 20), item.need_on);
  assert.equal(reminderDate("2028-02-28", 1), "2028-02-29");
  assert.equal(due({ need_on: null }, "2027-01-03"), false);
});

test("询价只含单件名称和规格，去掉家庭价格、日期和个人资料", () => {
  const item = { name: "提摩西草", spec: "一割 1kg", price_fen: 5990, bought_by: "小西", household_id: randomUUID(),
    bought_on: "2026-12-29", private_medical_notes: "家人备注" };
  assert.equal(inquiry(item), "你好，请问店里有「提摩西草」（一割 1kg）的现货吗？到店自取多少钱，什么时候可以取？");
  assert.doesNotMatch(inquiry({ ...item, spec: "" }), /（|5990|小西|2026|备注/);
});
