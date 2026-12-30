import { button, capture, client, expect, input, login, test } from "./support";

test("另一家庭不能读取详情或私密资料，也不能写档案、模板、迁移", async ({ page, family }) => {
  const a = await family();
  const b = await family();
  const tanks = await a.api.from("pet_units").insert(["旧鱼缸", "新鱼缸"].map((name) =>
    ({ household_id: a.home, name, unit_type: "habitat" as const, species: "水族" }))).select("id");
  expect(tanks.error).toBeNull();
  const [old, next] = tanks.data!;
  const secret = "过敏记录只在家庭甲显示";
  const main = await a.api.from("pet_units").insert({
    household_id: a.home, name: "灯鱼群", unit_type: "group", species: "水族", current_habitat_id: old.id,
    public_bio: { intro: "成群游动" }, private_medical_notes: secret,
  }).select("id").single();
  const id = main.data!.id;
  const { data: template } = await a.api.from("care_templates")
    .insert({ household_id: a.home, pet_unit_id: id, title: "私人喂食计划" }).select("id,revision").single();
  const other = await b.api.from("pet_units").insert({
    household_id: b.home, name: "另一只鱼", unit_type: "individual", species: "水族",
  }).select("id").single();
  const ownId = other.data!.id;
  const homeUrl = `/api/pets/${id}`;
  const ownUrl = `/api/pets/${ownId}`;
  const transfer = { from_habitat_id: old.id, to_habitat_id: next.id, note: "伪造迁移" };
  const edit = { unit_type: "group", name: "伪造名称", species: "水族", current_habitat_id: "",
    previous_habitat_id: old.id, household_id: a.home };
  const change = { template_id: template!.id, revision: template!.revision, is_active: "false" };

  const anonymous = await page.request.post(homeUrl + "/transfer", { form: transfer });
  expect(anonymous.status()).toBe(401);
  await login(page, b);
  await expect(page.locator(".pet-card")).toHaveCount(1);
  await expect(page.locator("main")).not.toContainText("灯鱼群");
  for (const suffix of ["", "/edit", "?tab=environment", "?tab=history"]) {
    const response = await page.goto(`/pets/${id}${suffix}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByText("无法查看这份档案")).toBeVisible();
    expect(await response!.text()).not.toMatch(/过敏记录只在家庭甲显示|私人喂食计划|灯鱼群/);
  }
  expect(await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("paw:lastViewedPetId")))).toBe(false);
  await capture(page, "denied");
  const blocked = [
    await page.request.patch(homeUrl, { form: edit }),
    await page.request.post(homeUrl + "/templates", { form: { title: "伪造模板" } }),
    await page.request.patch(homeUrl + "/templates", { form: change }),
    await page.request.patch(ownUrl + "/templates", { form: change }),
    await page.request.post(homeUrl + "/transfer", { form: transfer }),
    await page.request.post(ownUrl + "/transfer", { form: { ...transfer, from_habitat_id: "" } }),
    await page.request.post("/api/pets", { form: { ...edit, current_habitat_id: old.id } }),
  ];
  for (const res of blocked) {
    expect(res.status()).toBe(404);
    expect(await res.text()).not.toContain(secret);
  }
  const denied = await b.api.rpc("transfer_pet_unit", {
    p_household_id: a.home, p_unit_id: id, p_expected_habitat_id: old.id, p_to_habitat_id: next.id,
  });
  expect(denied.error?.code).toBe("42501");
  expect((await b.api.from("pet_units").select("*").eq("id", id)).data).toEqual([]);
  expect((await b.api.from("care_templates").update({ is_active: false }).eq("id", template!.id).select()).data).toEqual([]);
  expect((await b.api.from("unit_transfers").select("*").eq("pet_unit_id", id)).data).toEqual([]);
  for (const api of [client(), b.api]) {
    const card = await api.from("public_pet_cards").select("*").eq("id", id);
    expect(card.error).toBeNull();
    expect(card.data).toEqual([]);
    expect(JSON.stringify(card.data)).not.toMatch(/private_medical_notes|过敏记录/);
    const raw = await api.from("public_pet_cards").select("private_medical_notes").eq("id", id);
    expect(raw.error).not.toBeNull();
  }
  const ownCard = await a.api.from("public_pet_cards").select("*").eq("id", id).single();
  expect(ownCard.data).toMatchObject({ name: "灯鱼群", public_bio: { intro: "成群游动" } });
  expect(JSON.stringify(ownCard.data)).not.toMatch(/private_medical_notes|过敏记录/);
  const unchanged = await a.api.from("pet_units").select("name,current_habitat_id,private_medical_notes").eq("id",id).single();
  expect(unchanged.data).toEqual({ name: "灯鱼群", current_habitat_id: old.id, private_medical_notes: secret });
  expect((await a.api.from("care_templates").select("is_active").eq("pet_unit_id",id)).data).toEqual([{ is_active: true }]);
  expect((await a.api.from("unit_transfers").select("*").eq("pet_unit_id",id)).data).toEqual([]);
});

test("同一位置的两个并发请求仅一次成功，旧表单不能覆盖新位置", async ({ family, page }) => {
  const a = await family();
  const result = await a.api.from("pet_units").insert(["甲", "乙", "丙"].map((name) =>
    ({ household_id: a.home, name, unit_type: "habitat" as const, species: "水族" }))).select("id");
  const [old, first, second] = result.data!;
  const { data: pet } = await a.api.from("pet_units").insert({
    household_id: a.home, name: "灯鱼群", unit_type: "group", species: "水族", current_habitat_id: old.id,
  }).select("id").single();
  await login(page, a);
  const endpoint = `/api/pets/${pet!.id}/transfer`;
  const moves = await Promise.all([first, second].map((tank) => page.request.post(endpoint, {
    form: { from_habitat_id: old.id, to_habitat_id: tank.id, note: tank.id === first.id ? "第一次" : "第二次" },
  })));
  expect(moves.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winner = moves[0].ok() ? first : second;
  const current = await a.api.from("pet_units").select("current_habitat_id").eq("id", pet!.id).single();
  expect(current.data?.current_habitat_id).toBe(winner.id);
  const history = await a.api.from("unit_transfers").select("from_habitat_id,to_habitat_id,note").eq("pet_unit_id",pet!.id);
  expect(history.data).toEqual([{ from_habitat_id: old.id, to_habitat_id: winner.id, note: moves[0].ok() ? "第一次" : "第二次" }]);
});

for (const count of [2, 3]) {
  test(`换缸冲突后旧弹窗不能再次提交（${count} 个缸）`, async ({ family, page }) => {
    const owner = await family();
    const member = await family(true);
    const { api, home } = owner;
    const { data: invite } = await api.rpc("family_invitation", { p_home: home, p_action: "issue" }).single().throwOnError();
    await member.api.rpc("join_family", { p_code: invite.code!, p_confirm: invite.invite_id, p_name: "小夏" }).throwOnError();
    const { data: tanks } = await api.from("pet_units").insert(["甲缸", "乙缸", "丙缸"].slice(0, count).map((name) =>
      ({ household_id: home, name, unit_type: "habitat" as const, species: "水族" }))).select("id,name").throwOnError();
    const [from, current, other] = tanks;
    const { data: pet } = await api.from("pet_units").insert({
      household_id: home, name: "灯鱼群", unit_type: "group", species: "水族", current_habitat_id: from.id,
    }).select("id").single().throwOnError();
    await login(page, owner);
    await page.goto("/pets/" + pet.id + "?tab=environment");
    const open = button(page, "迁移到新环境 / 换缸");
    const confirm = button(page, "确认迁移");
    await open.click();
    await input(page, "to_habitat_id").selectOption((other ?? current).id);
    await input(page, "note").fill("甲缸清洗，临时迁出");
    await member.api.rpc("transfer_pet_unit", {
      p_household_id: home, p_unit_id: pet.id, p_expected_habitat_id: from.id, p_to_habitat_id: current.id,
    }).throwOnError();
    const response = page.waitForResponse((r) => r.url().endsWith("/transfer") && r.request().method() === "POST");
    await confirm.click();
    expect((await response).status()).toBe(409);
    await expect(page.locator(".current-habitat")).toContainText(current.name);
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("环境已变化");
    await expect(button(page, "关闭")).toBeEnabled();
    // 两缸时浏览器会自动改选原缸，三缸时仍可能沿用旧目标。两种情况都不能直接重试。
    expect(await confirm.isVisible() && await confirm.isEnabled()).toBe(false);
    const history = () => api.from("unit_transfers").select("from_habitat_id,to_habitat_id")
      .eq("pet_unit_id", pet.id).order("transferred_at").throwOnError();
    expect((await history()).data).toEqual([{ from_habitat_id: from.id, to_habitat_id: current.id }]);
    await button(page, "关闭").click();
    await open.click();
    await expect(input(page, "from_habitat_id")).toHaveValue(current.id);
    await expect(input(page, "note")).toHaveValue("");
    const target = other ?? from;
    await input(page, "to_habitat_id").selectOption(target.id);
    await confirm.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await history()).data).toEqual([
      { from_habitat_id: from.id, to_habitat_id: current.id },
      { from_habitat_id: current.id, to_habitat_id: target.id },
    ]);
  });
}
