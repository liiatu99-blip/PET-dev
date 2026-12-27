import sharp from "sharp";
import { button, capture, client, expect, input, link, login, test } from "./support";

test("自定义物种、头像上传与还原、公开和私密分区、编辑迁移", async ({ page, family }) => {
  const user = await family();
  const { api, home } = user;
  const { data: tank, error } = await api.from("pet_units").insert({
    household_id: home, name: "南窗鸟笼", unit_type: "habitat", species: "鸟类",
  }).select("id").single();
  expect(error).toBeNull();

  await login(page, user);
  await link(page, "新建档案").click();
  await button(page, "保存档案").click();
  await expect(page.getByText("请填写名称。")).toBeVisible();
  await input(page, "name").fill("年糕");
  await expect(page.getByText("请填写名称。")).not.toBeVisible();
  await button(page, "犬").click();
  await page.setViewportSize({ width: 390, height: 955 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, "profile-form");
  await input(page, "name").fill("小满");
  await button(page, "其他").click();
  await input(page, "species").fill("虎皮鹦鹉");
  await input(page, "avatar").setInputFiles("public/pet-family.webp");
  await expect(page.locator(".pet-photo img")).toHaveAttribute("src", /^blob:/);
  // 重新挑选时碰到不支持的文件，不能把上一次已选的有效照片一并清掉。
  await input(page, "avatar").setInputFiles({ name: "无效.txt", mimeType: "text/plain", buffer: Buffer.from("无效") });
  await expect(page.locator(".pet-photo .form-error")).toContainText("请选择");
  await expect(page.locator(".pet-photo img")).toHaveAttribute("src", /^blob:/);
  await input(page, "personality").fill("亲人、好奇");
  await input(page, "size").fill("小型");
  await input(page, "play_styles").fill("站肩、学说话");
  await input(page, "intro").fill("喜欢在窗边听歌。");
  await input(page, "allergies").fill("对某些花粉敏感");
  await input(page, "medical").fill("复查记录仅限家人");
  await input(page, "feeding").fill("早晚各一次，注意换水");
  await input(page, "feeding").blur();
  await page.setViewportSize({ width: 390, height: 1050 });
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await capture(page, "privacy");
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "保存档案").click();
  await expect(page.getByText("档案已保存")).toBeVisible();
  await expect(page.getByText("温度检查")).toBeVisible();
  await expect(page.getByText("湿度检查")).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const own = await api.from("pet_units").select("*").eq("id", id).single();
  expect(own.error).toBeNull();
  expect(own.data?.species).toBe("虎皮鹦鹉");
  expect(own.data?.private_medical_notes).toContain("复查记录仅限家人");
  expect(own.data?.public_bio).toEqual({
    personality: ["亲人", "好奇"], size: "小型", play_styles: ["站肩", "学说话"], intro: "喜欢在窗边听歌。",
  });
  expect(own.data?.avatar_url).toMatch(/^data:image\/webp;base64,/);
  const meta = await sharp(Buffer.from(own.data!.avatar_url!.split(",")[1], "base64")).metadata();
  expect(meta).toMatchObject({ width: 256, height: 256, format: "webp" });
  expect(meta.exif).toBeUndefined();
  const anon = client();
  const hidden = await anon.from("public_pet_cards").select("*").eq("id", id);
  expect(hidden.error).toBeNull();
  expect(hidden.data).toEqual([]);
  const card = await user.api.from("public_pet_cards").select("*").eq("id", id).single();
  expect(card.error).toBeNull();
  expect(Object.keys(card.data!).sort()).toEqual(
    ["id", "household_id", "unit_type", "name", "species", "avatar_url", "public_bio"].sort());
  expect(JSON.stringify(card.data)).not.toMatch(/private_medical_notes|复查记录|花粉|注意换水/);
  await link(page, "跳过").click();
  await page.reload();
  await expect(page.locator(".pet-overview img")).toHaveAttribute("src", /^data:image\/webp/);
  await page.getByText("查看档案资料").click();
  await expect(page.getByText("复查记录仅限家人")).toBeVisible();
  await link(page, "编辑档案").click();
  await expect(input(page, "medical")).toHaveValue("复查记录仅限家人");
  await expect(button(page, "群体")).toBeDisabled();
  await input(page, "name").fill("满满");
  await input(page, "current_habitat_id").selectOption(tank!.id);
  await button(page, "默认头像").click();
  await button(page, "保存").click();
  await expect(page.locator("h1")).toHaveText("满满");
  await expect(page.locator(".pet-overview img")).toHaveAttribute("src", "/breeds/bi1.webp");
  const updated = await api.from("pet_units").select("species,breed").eq("id", id).single();
  expect(updated.data).toEqual({ species: "虎皮鹦鹉", breed: null });
  await expect(page.locator(".pet-avatar")).toHaveAttribute("data-species", "3");
  await link(page, "环境迁移").click();
  await expect(page.locator(".transfers li")).toHaveCount(1);
  await expect(page.locator(".transfers li")).toContainText("未绑定 → 南窗鸟笼");
  await link(page, "编辑档案").click();
  await input(page, "feeding").fill("清晨换水");
  await button(page, "保存档案").click();
  await expect(page.locator("h1")).toHaveText("满满");
  await link(page, "环境迁移").click();
  await expect(page.locator(".transfers li")).toHaveCount(1);
  const saved = await api.from("pet_units").select("name,avatar_url,private_medical_notes").eq("id", id).single();
  expect(saved.data?.avatar_url).toBeNull();
  expect(saved.data?.private_medical_notes).toContain("清晨换水");

  const invalid = await page.request.post("/api/pets", { multipart: {
    name: "无效上传", species: "猫", unit_type: "individual", current_habitat_id: "",
    avatar: { name: "bad.jpg", mimeType: "image/jpeg", buffer: Buffer.from("无效图片") },
  } });
  expect(invalid.status()).toBe(400);
  expect((await api.from("pet_units").select("id").eq("household_id", home)).data).toHaveLength(2);
});
