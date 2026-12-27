import { button, capture, expect, input, link, test } from "./support";

test("新家庭在首页选宠物、修改时间、去掉任务，再完成第一条，网络失败可重试", async ({ page, family }) => {
  const account = await family();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/login");
  await input(page, "email").fill(account.email);
  await input(page, "password").fill(account.password);
  await button(page, "登录").click();
  await expect(page.getByText("家里有谁呀？")).toBeVisible();
  await capture(page, "welcome");
  await button(page, "猫").click();
  await button(page, "建档并查看今天").click();
  await expect(page.locator("form .form-error")).toContainText("名字");
  await input(page, "name").fill("栗子");
  await page.getByLabel("喂粮时间").fill("07:15");
  await page.getByText("铲屎", { exact: false }).first().click();
  await expect(page.getByLabel("铲屎时间")).toBeDisabled();
  await capture(page, "welcome-plan");
  await page.route("**/api/pets/first", (route) => route.abort(), { times: 1 });
  await button(page, "建档并查看今天").click();
  await expect(page.locator("form .form-error")).toContainText("连接失败");
  await expect(input(page, "name")).toHaveValue("栗子");
  await button(page, "建档并查看今天").click();
  await expect(button(page, "栗子")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".care-tasks li")).toHaveCount(1);
  await expect(page.locator(".care-next")).toContainText("07:15");
  await button(page, "记录喂粮").click();
  await input(page, "value").fill("50");
  await button(page, "保存记录").click();
  await expect(page.getByText("今天的计划都完成啦！")).toBeVisible();
  await expect(page.locator(".care-entries")).toContainText("50 克");
  await link(page, "档案").click();
  await expect(page.locator(".pet-card")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("首档可选环境和自定义种类，全部取消后能继续添模板", async ({ page, family }) => {
  const account = await family();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/login");
  await input(page, "email").fill(account.email);
  await input(page, "password").fill(account.password);
  await button(page, "登录").click();
  await button(page, "其他").click();
  await button(page, "生活环境").click();
  await input(page, "species").fill("雨林");
  await input(page, "name").fill("阳台雨林箱");
  for (const label of await page.locator(".first-task label").all()) await label.click();
  await capture(page, "welcome-compact");
  await button(page, "建档并查看今天").click();
  await expect(link(page, "添加照护模板")).toBeVisible();
  const { data } = await account.api.from("pet_units").select("unit_type,species,name");
  expect(data).toEqual([{ unit_type: "habitat", species: "雨林", name: "阳台雨林箱" }]);
});

test("一只宠物完成后能看清全家的剩余任务，不重复安排", async ({ page, family }) => {
  const user = await family();
  const { data } = await user.api.from("pet_units").insert([
    { name: "栗子", species: "猫", unit_type: "individual", household_id: user.home },
    { name: "草缸", species: "水族", unit_type: "habitat", household_id: user.home },
  ]).select("id,name");
  await user.api.from("care_templates").insert(data!.map((p) => ({
    household_id: user.home, pet_unit_id: p.id, title: p.name === "草缸" ? "检查水温" : "铲屎",
  })));
  await page.goto("/login");
  await input(page, "email").fill(user.email);
  await input(page, "password").fill(user.password);
  await button(page, "登录").click();
  await button(page, "栗子").click();
  await button(page, "完成铲屎").click();
  await expect(page.locator(".care-clear")).toContainText("栗子今天的计划都完成啦");
  await button(page, "全家还有 1 项待办").click();
  await expect(button(page, "全家")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "完成草缸的检查水温")).toBeVisible();
  await expect(page.locator(".care-count")).toHaveText("已做 1 / 2");
});
