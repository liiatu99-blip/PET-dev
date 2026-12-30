import { fork } from "node:child_process";
import { once } from "node:events";
import { button, expect, input, test } from "./support";

test.use({ timezoneId: "Asia/Shanghai", reducedMotion: "reduce" });
const before = "2028-02-29T23:59:35+08:00";
const after = "2028-03-01T00:00:06+08:00";

for (const mode of ["定时同步", "返回前台", "模板变更", "昨日已完成"]) {
  test(`北京时间跨日保留观察，${mode}`, async ({ page, family }) => {
    const owner = await family();
    const { api, home } = owner;
    const { data: pet } = await api.from("pet_units").insert({
      household_id: home, unit_type: "individual", name: "年糕", species: "猫",
    }).select("id").single().throwOnError();
    const { data: task } = await api.from("care_templates").insert({
      household_id: home, pet_unit_id: pet.id, title: "活动观察", field_type: "text",
      schedule_cron: mode === "昨日已完成" ? "daily" : "custom",
    }).select("id,revision").single().throwOnError();
    // 2028-03-01 是周三。保留弹窗的同时，新一天的清单必须正常切换。
    if (mode === "定时同步") await api.from("care_templates").insert({
      household_id: home, pet_unit_id: pet.id, title: "周三换水", schedule_cron: "weekly", weekday: 3,
    }).throwOnError();

    // 前后端使用同一对固定时刻。单独启动本机构建，不向业务代码加入改时钟的接口。
    const server = fork("tests/fixtures/care-clock.mjs", [], { execArgv: [], env: { ...process.env, NODE_ENV: "production" } });
    async function setTime(instant: string) {
      server.send(instant);
      await once(server, "message");
      await page.clock.setFixedTime(new Date(instant));
    }
    try {
      const [url] = await once(server, "message");
      await page.clock.install({ time: new Date(before) });
      await setTime(before);
      await page.goto(url + "/login");
      await input(page, "email").fill(owner.email);
      await input(page, "password").fill(owner.password);
      const initial = page.waitForResponse(url + "/api/care/sync");
      await button(page, "登录").click();
      expect(await (await initial).json()).toMatchObject({ day: "2028-02-29", time: "23:59" });
      await expect(page.locator(".care-task", { hasText: "周三换水" })).toHaveCount(0);
      await button(page, "记录活动观察").click();
      const note = "晚饭后绕着房间走了两圈";
      await input(page, "value").fill(note);
      if (mode === "模板变更") await api.from("care_templates").update({ title: "新观察" }).eq("id", task.id).throwOnError();

      // 核对送出的日期、发生时刻与版本，不用真实数据库时间判断这两个模拟日期是否在未来。
      const writes: Record<string, FormDataEntryValue>[] = [];
      await page.route("**/api/pets/" + pet.id + "/care", async (route) => {
        const req = route.request();
        const form = await new Response(new Uint8Array(req.postDataBuffer()!), { headers: req.headers() }).formData();
        writes.push(Object.fromEntries(form));
        if (mode === "昨日已完成") {
          await route.fulfill({ status: 409, json: { error: "家里已经有人记过了，请查看完成记录。" } });
        } else await route.fulfill({ json: { id: pet.id } });
      });
      await setTime(after);
      const synced = page.waitForResponse(url + "/api/care/sync");
      if (mode === "定时同步") await page.clock.fastForward(31000);
      else await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      expect(await (await synced).json()).toMatchObject({ day: "2028-03-01", time: "00:00" });
      await expect(page.locator(".care-date")).toContainText("3月1日");
      if (mode === "定时同步") await expect(page.locator(".care-task", { hasText: "周三换水" })).toHaveCount(1);
      const dialog = page.getByRole("dialog");
      expect(await dialog.count()).toBe(1);
      await expect(input(page, "value")).toHaveValue(note);
      await expect(button(page, "保存记录")).toHaveCount(0);
      expect(writes).toHaveLength(0);
      if (mode === "模板变更") {
        await expect(dialog.getByRole("alert")).toContainText("已更新");
        await expect(dialog.locator('button[type="submit"]')).toHaveCount(0);
        return;
      }
      const today = mode === "返回前台";
      await button(page, today ? "作为今天的新记录" : "补记到 2028-02-29").click();
      if (mode === "昨日已完成") {
        await expect(dialog.getByRole("alert")).toContainText("已经有人记过");
        await expect(input(page, "value")).toHaveValue(note);
      } else await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ template: task.id, revision: task.revision, value: note,
        action: today ? "add" : "backfill", day: today ? "2028-03-01" : "2028-02-29", time: today ? "" : "23:59" });
    } finally { server.kill(); }
  });
}
