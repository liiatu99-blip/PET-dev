import { button, expect, login, test } from "./support";
import { localDatabase } from "../local-db";

test("已结束托管的 1200 条回执只在展开单份时读取，刷新与过期不带历史正文", async ({ page, family }) => {
  const owner = await family();
  const { home, api } = owner;
  const { data: pet } = await api.from("pet_units").insert({
    household_id: home, unit_type: "individual", name: "年糕", species: "猫",
  }).select("id").single().throwOnError();
  const { data: task } = await api.from("care_templates").insert({
    household_id: home, pet_unit_id: pet.id, title: "活动观察", schedule_cron: "custom", field_type: "text",
  }).select("id,revision").single().throwOnError();
  const db = localDatabase();
  await db.connect();
  try {
    // 同一时刻签发、记录，分页还须以编号区分。0 号托管仍生效。
    await db.query(`WITH grants AS (
      INSERT INTO public.handover_grants (household_id,pet_unit_id,pet_name,unit_type,species,token,caregiver_name,
        allowed_template_ids,template_titles,template_revisions,created_at,claimed_at,expires_at)
      SELECT $1,$2,'年糕','individual','猫',gen_random_uuid()::text,'家人'||i,
        ARRAY[$3::uuid],ARRAY['活动观察'],ARRAY[$4::uuid],now()-interval '2 days',now()-interval '2 days',
        CASE WHEN i=0 THEN now()+interval '1 day' ELSE now()-interval '1 day' END
      FROM generate_series(0,60) i RETURNING id,caregiver_name
    )
    INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,handover_grant_id,task_date,created_at,
      on_demand,record_type,template_title,value_text,executor_name)
    SELECT $1,$2,$3,g.id,(now() AT TIME ZONE 'Asia/Shanghai')::date-2,now()-interval '2 days',
      true,'text','活动观察',CASE WHEN g.caregiver_name='家人0' THEN '生效回执' ELSE '历史观察'||i END,g.caregiver_name
    FROM grants g CROSS JOIN generate_series(1,20) i WHERE g.caregiver_name<>'家人0' OR i=1`,
    [home, pet.id, task.id, task.revision]);
    await page.clock.install();
    await login(page, owner);
    const response = await page.goto("/profile/handover");
    const ended = page.locator(".hand-ended");
    await expect(ended.locator("> summary")).toContainText("60");
    await expect(page.getByText(/生效回执/)).toBeVisible();
    expect(await ended.locator("li").count()).toBe(0);
    expect((await response!.text()).includes("历史观察")).toBe(false);
    // 在把真实刷新响应交给浏览器前取样，避免流式请求完成后浏览器已释放响应正文。
    const refreshes: boolean[] = [];
    await page.route("**/profile/handover?*", async (route) => {
      const request = route.request();
      if (request.method() !== "GET" || request.headers().rsc !== "1" || request.headers()["next-router-prefetch"]) {
        return route.continue();
      }
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      refreshes.push((await result.text()).includes("历史观察"));
      await route.fulfill({ response: result });
    });
    async function refresh(auto: boolean) {
      const before = refreshes.length;
      if (auto) await page.clock.fastForward(21000);
      else await button(page, "刷新清单").click();
      await expect.poll(() => refreshes.length).toBeGreaterThan(before);
      expect(refreshes).not.toContain(true);
    }
    await refresh(true);
    await ended.locator("> summary").click();
    const cards = ended.locator(".hand-receipt");
    await expect(cards).toHaveCount(10);
    const firstPage = await cards.locator(".hand-pet p").allTextContents();
    await button(page, "更早托管").click();
    await expect(cards.first().locator(".hand-pet p")).not.toHaveText(firstPage[0]);
    await expect(cards).toHaveCount(10);
    expect(new Set([...firstPage, ...await cards.locator(".hand-pet p").allTextContents()]).size).toBe(20);
    await button(page, "较新托管").click();
    await expect(cards.locator(".hand-pet p")).toHaveText(firstPage);
    const records = cards.first().locator(".hand-records");
    await expect(ended.locator("li")).toHaveCount(0);
    await records.locator("summary").click();
    await expect(records.locator("summary")).toContainText("20 条有效记录");
    await expect(ended.locator("li")).toHaveCount(10);
    const rows = records.locator("li strong");
    const recent = await rows.allTextContents();
    await records.getByRole("button", { name: "更早回执" }).click();
    await expect(rows.first()).not.toHaveText(recent[0]);
    await expect(rows).toHaveCount(10);
    expect(new Set([...recent, ...await rows.allTextContents()]).size).toBe(20);
    await refresh(true);
    await expect(rows).toHaveCount(10);
    await records.locator("li").first().getByRole("button").click();
    await button(page, "确认撤销").click();
    await expect(records.locator("summary")).toContainText("19 条有效记录");
    await expect(records).toContainText("户主已撤销");
    await ended.locator("> summary").click();
    await expect(ended.locator("li")).toHaveCount(0);
    await db.query("UPDATE public.handover_grants SET expires_at=now()-interval '1 second' WHERE household_id=$1 AND caregiver_name='家人0'", [home]);
    await refresh(false);
    await expect(ended.locator("> summary")).toContainText("61");
    await expect(page.getByText(/生效回执/)).toHaveCount(0);
  } finally { await db.end(); }
});
