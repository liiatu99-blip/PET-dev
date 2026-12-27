import assert from "node:assert/strict";
import { test } from "node:test";
import { cue, stride, trot } from "@/components/motion/timing";

test("小跑时支撑脚匀速后移，摆腿与下一步的落点和速度相接", () => {
  const delta = 1e-5;
  const speed = (t: number) => (stride(t + delta).reach - stride(t).reach) / delta;
  for (const time of [0, .07, .27, .45, .46, 1 - delta]) {
    assert.ok(Math.abs(speed(time) - speed(0)) < .001);
    assert.ok(stride(time).lift < 1e-7);
  }
  assert.ok(stride(.7).lift > .9);
});

test("起跳由蹲低开始，腾空时收腿，着地后回到正在进行的步态", () => {
  const step = (age: number) => trot(.29, age, 50, 9);
  assert.ok(step(.07).rise < step(0).rise);
  assert.equal(step(.4).fold, 1);
  assert.equal(step(.68).air, 0);
  assert.deepEqual(step(1), step(10));
  // 自动振翅到一半时轻触，不能让翅膀突然收起。
  assert.ok(Math.abs(cue(3.5, 8, 3, 0) - .5) < 1e-6);
  assert.ok(cue(3.5, 8, 3, 1.2) < 0);
});
