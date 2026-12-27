import { button, capture, client, expect, input, link, login, test } from "./support";

test("按图给各类伙伴建档，按类别和拼音找种类，群体使用自己的模板", async ({ page, family }) => {
  const user = await family();
  await login(page, user);
  await link(page, "新建档案").click();
  await input(page, "name").fill("小米");
  await button(page, "按名字找").click();
  await page.getByRole("searchbox").fill("六角恐龙");
  await capture(page, "cross-picker");
  await button(page, "墨西哥钝口螈").click();
  await expect(button(page, "两栖")).toHaveAttribute("aria-pressed", "true");
  await expect(input(page, "breed")).toHaveValue("墨西哥钝口螈");
  await expect(page.locator(".photo-preview img")).toHaveAttribute("src", "/breeds/am1.webp");
  await page.setViewportSize({ width: 320, height: 568 });
  await button(page, "鸟类").click();
  await button(page, "选择鸟的种类").click();
  await capture(page, "bird-picker");
  await page.getByRole("searchbox").fill("hpyw");
  await button(page, "虎皮鹦鹉").click();
  await expect(page.locator(".photo-preview img")).toHaveAttribute("src", "/breeds/bi1.webp");
  await expect(page.locator(".photo-preview")).toBeInViewport({ ratio: .95 });
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "budgie-profile");
  for (const [species, alias, expected, file] of [
    ["兔子", "荷垂", "荷兰垂耳兔", "ra2"],
    ["小宠", "荷兰猪", "豚鼠", "sm5"],
    ["爬宠", "baowenshougong", "豹纹守宫", "re1"],
    ["两栖", "六角恐龙", "墨西哥钝口螈", "am1"],
    ["虫宠", "djx", "独角仙", "in1"],
    ["其他", "小香猪", "迷你猪", "ot1"],
  ]) {
    await button(page, species).click();
    await expect(input(page, "breed")).toHaveValue("");
    await page.locator(".breed-trigger").click();
    await page.getByRole("searchbox").fill(alias);
    await button(page, expected).click();
    await expect(input(page, "breed")).toHaveValue(expected);
    await expect(page.locator(".photo-preview img")).toHaveAttribute("src", `/breeds/${file}.webp`);
  }
  await button(page, "水族").click();
  await button(page, "群体").click();
  await input(page, "name").fill("小樱桃");
  await button(page, "选择水族种类").click();
  await button(page, "全部").click();
  await button(page, "虾蟹").click();
  await expect(button(page, "锦鲤")).toHaveCount(0);
  await capture(page, "shrimp-picker");
  await button(page, "樱花虾").click();
  await button(page, "保存").click();
  await expect(page.getByText("档案已保存")).toBeVisible();
  await expect(page.locator(".pet-overview")).toContainText("水族 · 樱花虾");
  const id = new URL(page.url()).pathname.split("/").pop()!;
  await button(page, "和小樱桃打个招呼").tap();
  await link(page, "跳过").click();
  await button(page, "从常用模板添加").click();
  await page.getByRole("checkbox", { name: /周六换水/ }).uncheck();
  await button(page, "添加所选模板").click();
  await expect(button(page, "编辑活动观察")).toBeVisible();
  await page.getByRole("switch", { name: "停用水温" }).click();
  await expect(page.getByRole("switch", { name: "启用水温" })).toBeVisible();
  await button(page, "从常用模板添加").click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await capture(page, "remaining-template");
  await page.getByRole("checkbox", { name: /周六换水/ }).uncheck();
  await expect(button(page, "请先勾选任务")).toBeDisabled();
  await page.getByRole("checkbox", { name: /周六换水/ }).check();
  await button(page, "添加所选模板").click();
  await expect(button(page, "编辑周六换水")).toBeVisible();
  await expect(button(page, "从常用模板添加")).toHaveCount(0);
  await expect(page.locator(".template-rows li")).toHaveCount(3);
  await page.reload();
  await expect(page.locator(".pet-overview img")).toHaveAttribute("src", "/breeds/aw1.webp");
  const pet = await user.api.from("pet_units").select("breed,unit_type,species").eq("id", id).single();
  expect(pet.data).toEqual({ breed: "樱花虾", unit_type: "group", species: "水族" });
  const hidden = await client().from("public_pet_cards").select("*").eq("id", id);
  expect(hidden.error).toBeNull();
  expect(hidden.data).toEqual([]);
  const card = await user.api.from("public_pet_cards").select("*").eq("id", id).single();
  expect(card.error).toBeNull();
  expect(JSON.stringify(card.data)).not.toMatch(/breed|樱花虾|private_medical_notes/);
  await link(page, "编辑档案").click();
  await button(page, "选择水族种类").click();
  await page.getByRole("searchbox").fill("自家的虾");
  await button(page, "手动填写种类").click();
  await button(page, "确定").click();
  await button(page, "保存").click();
  await expect(page.locator(".pet-overview")).toContainText("水族 · 自家的虾");
});
