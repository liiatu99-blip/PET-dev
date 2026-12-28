import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { button, capture, client, expect, input, link, login, test } from "./support";
import { cleanupFamilies, localDatabase } from "../local-db";

test("找回密码使用一次性邮件短码，不登录浏览器，重放无效", async ({ page, family }) => {
  const inbox = process.env.PET_TEST_INBOX;
  test.skip(!inbox, "需要隔离的本机收信目录，文件名为测试邮箱，正文仅含验证码");
  const owner = await family();
  const file = join(inbox!, owner.email);
  const password = "Fresh-" + randomUUID();
  await page.goto("/login");
  await link(page, "忘记密码？").click();
  await expect(page.locator("h1")).toHaveText("找回密码");
  await input(page, "email").fill(owner.email);
  await button(page, "发送验证码").click();
  await expect(page.locator("h1")).toHaveText("设置新密码");
  await expect.poll(() => readFile(file, "utf8").then(() => true, () => false)).toBe(true);
  const code = (await readFile(file, "utf8")).trim();
  await unlink(file);
  await input(page, "code").fill(code);
  await input(page, "new_password").fill(password);
  await input(page, "repeat").fill(password);
  await button(page, "重设密码").click();
  await expect(page.getByText("密码已更新，请用新密码登录。")).toBeVisible();
  expect(page.url().includes(code)).toBe(false);
  const replay = await client().auth.verifyOtp({ email: owner.email, token: code, type: "recovery" });
  expect(replay.data.session).toBeNull();
  await login(page, { ...owner, password });
});

test("账号页复验密码后才可导出本户资料，修改密码后重新登录", async ({ page, family }) => {
  const owner = await family();
  const stranger = await family();
  const secret = "家庭过敏备注-" + randomUUID();
  const sample = { name: "年糕", species: "犬", unit_type: "individual" as const };
  expect((await owner.api.from("pet_units").insert({ ...sample, household_id: owner.home, private_medical_notes: secret })).error).toBeNull();
  await stranger.api.from("pet_units").insert({ ...sample, household_id: stranger.home, private_medical_notes: "另一个家庭" });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await login(page, owner);
  await link(page, "我的").click();
  await page.getByRole("link", { name: /账号与数据/ }).click();
  await expect(page.locator("h1")).toHaveText("账号与数据");
  await capture(page, "account");
  await button(page, "导出数据").click();
  await input(page, "password").fill("wrong");
  await button(page, "下载数据文件").click();
  await expect(page.locator(".form-error")).toContainText("当前密码不正确");
  await input(page, "password").fill(owner.password);
  const download = page.waitForEvent("download");
  await button(page, "下载数据文件").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^PET-.*[.]json$/);
  const json = await readFile(await file.path(), "utf8");
  const result = JSON.parse(json);
  expect(result.data.pets).toHaveLength(1);
  expect(result.data.pets[0].private_medical_notes).toBe(secret);
  expect(json).not.toMatch(/另一个家庭|token|browser_digest|fingerprint|request_id|service_role/);
  await file.delete();
  await button(page, "关闭").click();
  await button(page, "修改密码").click();
  const password = "Update-" + randomUUID();
  await input(page, "password").fill(owner.password);
  await input(page, "new_password").fill(password);
  await input(page, "repeat").fill(password);
  await button(page, "保存新密码").click();
  await expect(page.locator(".auth-success")).toContainText("密码已更新");
  expect((await client().auth.signInWithPassword({ email: owner.email, password: owner.password })).data.session).toBeNull();
  await login(page, { ...owner, password });
  expect(errors).toEqual([]);
});

test("单人家庭须明确确认，注销后旧会话不能重新建家", async ({ page, family }) => {
  const owner = await family();
  await owner.api.from("pet_units").insert({ household_id: owner.home, name: "年糕", species: "犬", unit_type: "individual" });
  await login(page, owner);
  await page.goto("/account");
  await button(page, "注销账号").click();
  await expect(page.locator(".account-impact")).toContainText("唯一的成员");
  await input(page, "confirmation").fill("确认注销");
  await input(page, "password").fill(owner.password);
  await button(page, "永久注销账号").click();
  await expect(page.locator(".form-error")).toContainText("注销并删除家庭");
  await input(page, "confirmation").fill("注销并删除家庭");
  await input(page, "password").fill(owner.password);
  await button(page, "永久注销账号").click();
  await expect(page.locator(".auth-success")).toContainText("账号已注销");
  const db = localDatabase();
  await db.connect();
  try {
    for (const table of ["auth.users", "public.households"]) {
      const res = await db.query("SELECT 1 FROM " + table + " WHERE id IN ($1,$2)", [owner.home, owner.uid]);
      expect(res.rows).toHaveLength(0);
    }
  } finally { await db.end(); }
  expect((await owner.api.rpc("create_household", { p_name: "旧会话" })).error).toBeTruthy();
});

test("多人家庭须选择接任人，注销后保留档案，邀请失效", async ({ page, family }) => {
  const owner = await family();
  const member = await family(true);
  const { data: invite } = await owner.api.rpc("family_invitation", { p_home: owner.home, p_action: "issue" }).single();
  expect((await member.api.rpc("join_family", { p_code: invite!.code!, p_confirm: invite!.invite_id, p_name: "小夏" })).error).toBeNull();
  const old = await owner.api.rpc("family_invitation", { p_home: owner.home, p_action: "issue" }).single();
  expect(old.data?.code).toBeTruthy();
  await owner.api.from("pet_units").insert({ household_id: owner.home, name: "小猫", species: "猫", unit_type: "individual" });
  await login(page, owner);
  await page.goto("/account");
  await button(page, "注销账号").click();
  await expect(page.locator(".account-impact")).toContainText("新户主");
  await button(page, "永久注销账号").click();
  await expect(page.locator(".form-error")).toContainText("接任户主");
  await input(page, "successor").selectOption(member.uid);
  await input(page, "password").fill(owner.password);
  await input(page, "confirmation").fill("确认注销");
  await button(page, "永久注销账号").click();
  await expect(page.locator(".auth-success")).toContainText("账号已注销");
  expect((await member.api.from("household_members").select("role")).data).toEqual([{ role: "owner" }]);
  expect((await member.api.rpc("family_invitation", { p_home: owner.home })).data).toEqual([]);
  expect((await member.api.from("pet_units").select("name")).data).toEqual([{ name: "小猫" }]);
});

test("邮箱注册后新建家庭，选择常用任务，回首页继续照护", async ({ page }) => {
  const email = "pet-m2-" + randomUUID() + "@example.com";
  const source = "e2e-" + randomUUID();
  const db = localDatabase();
  await db.connect();
  try {
    await page.goto("/register");
    await input(page, "email").fill(email);
    await input(page, "password").fill("Test-" + randomUUID());
    await button(page, "注册").click();
    await expect(page.locator("h1")).toHaveText("创建家庭");
    await expect(input(page, "channel")).toHaveCount(0);
    await expect(input(page, "code")).toHaveCount(0);
    await capture(page, "family-create");
    await input(page, "name").fill("abcdef01-23456789 fedcba98");
    await button(page, "创建家庭").click();
    await expect(page.locator("form").getByRole("alert")).toContainText("加入家庭");
    await expect(input(page, "name")).toHaveValue("");
    await input(page, "name").fill("一方小家");
    await button(page, "创建家庭").click();
    await expect(page.getByText("家里有谁呀？")).toBeVisible();
    await button(page, "水族").click();
    await button(page, "一群").click();
    await input(page, "name").fill("灯鱼群");
    await button(page, "建档并查看今天").click();
    await button(page, "完成喂食").click();
    await expect(page.locator(".care-entries")).toContainText("喂食");
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(page.locator(".care-entries")).toContainText("喂食");
    const result = await db.query(
      `SELECT h.source_channel FROM public.households h JOIN public.household_members m ON m.household_id=h.id
        JOIN auth.users u ON u.id=m.user_id WHERE u.email=$1 AND m.role='owner'`, [email]);
    expect(result.rows).toEqual([{ source_channel: "direct" }]);
  } finally {
    try {
      // 仅给本用例通过网页新建的家庭补上测试清理标记。
      await db.query(
        `UPDATE public.households h SET source_channel=$1 FROM public.household_members m, auth.users u
         WHERE h.id=m.household_id AND m.user_id=u.id AND u.email=$2 AND m.role='owner' AND h.source_channel='direct'`,
        [source, email]);
      await cleanupFamilies(db, source, [email]);
    } finally { await db.end(); }
  }
});
