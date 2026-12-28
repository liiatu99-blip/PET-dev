import { capture, expect, link, login, test } from "./support";
import { localDatabase } from "../local-db";

test("千条历史按游标翻页，返回最新，趋势独立切换时段，换缸和更正跨页仍可追溯", async ({ page, family }) => {
  const account = await family();
  const { api, home } = account;
  const { data: pet } = await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", name: "泡泡", species: "水族",
  }).select("id").single().throwOnError();
  const { data: task } = await api.from("care_templates").insert({
    household_id: home, pet_unit_id: pet.id, title: "水温", field_type: "number", unit_label: "°C", schedule_cron: "custom",
  }).select("id").single().throwOnError();
  const db = localDatabase();
  await db.connect();
  try {
    await db.query(`WITH days AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date-i AS day,i FROM generate_series(0,1000) i)
      INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,created_at,logged_at,
        value_number,record_type,unit_label,template_title,on_demand,executor_name)
      SELECT $1,$2,$3,day,day::timestamp AT TIME ZONE 'Asia/Shanghai',now(),
        22+(i%13)/10.0,'number','°C','水温',true,'家人' FROM days`, [home, pet.id, task.id]);
    await db.query(`UPDATE public.care_logs SET voided_at=now(),superseded_by=(
        SELECT id FROM public.care_logs WHERE pet_unit_id=$1 ORDER BY task_date DESC LIMIT 1)
      WHERE pet_unit_id=$1 AND task_date=(now() AT TIME ZONE 'Asia/Shanghai')::date-30`, [pet.id]);
    await db.query(`INSERT INTO public.unit_transfers(pet_unit_id,transferred_at,note)
      VALUES ($1,((now() AT TIME ZONE 'Asia/Shanghai')::date-29+time '12:00') AT TIME ZONE 'Asia/Shanghai','换缸观察')`, [pet.id]);
  } finally { await db.end(); }

  await page.setViewportSize({ width: 320, height: 650 });
  await login(page, account);
  await page.goto("/pets/" + pet.id + "?tab=history");
  const rows = page.locator(".history li");
  const first = rows.first();
  await expect(rows).toHaveCount(30);
  await expect(first).toContainText("更正后");
  await expect(rows.last()).toContainText("换缸观察");
  await expect(link(page, "近 30 天")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("application", { name: "水温数值趋势，30 条记录" })).toBeVisible();
  await expect(page.locator(".recharts-line-dot")).toHaveCount(0);
  await link(page, "近 90 天").click();
  await expect(page.locator(".trend-note")).toContainText("共 89 条");
  await link(page, "全部").click();
  await expect(page.locator(".trend-note")).toContainText("共 1000 条");
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.getElementById("weight-chart")?.scrollIntoView({ block: "start" }));
  await capture(page, "history-1000");
  await link(page, "更早记录").click();
  await expect(link(page, "回到最新")).toBeVisible();
  await expect(rows).toHaveCount(30);
  await expect(rows.nth(1)).toContainText("原记录已更正");
  await expect(rows.filter({ hasText: "换缸观察" })).toHaveCount(0);
  await expect(page.locator(".trend-note")).toContainText("共 1000 条");
  await page.evaluate(() => document.querySelector(".history-pages")?.scrollIntoView({ block: "end" }));
  await capture(page, "history-pages");
  await link(page, "较新记录").click();
  await expect(first).toContainText("更正后");
  await expect(link(page, "较新记录")).toHaveCount(0);
  await link(page, "更早记录").click();
  await link(page, "回到最新").click();
  await expect(first).toContainText("更正后");
  await expect(page.locator(".history li")).toHaveCount(30);
});
