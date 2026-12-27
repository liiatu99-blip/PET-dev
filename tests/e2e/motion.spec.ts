import { button, expect, input, link, test } from "./support";

test("轻触登录插画有回应，关闭动画后仍能遮眼和切换表单", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/login");
  const scene = page.locator(".login-art .scene");
  const canvas = scene.locator("canvas");
  await expect(canvas).toHaveCSS("opacity", "1");

  // 小狗前方原本是纸面，按下时出现红心，随后重新留白。
  const heart = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext("2d")!;
    const { data } = ctx.getImageData(45, 238, 139, 162);
    let red = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 190 && data[i + 1] < 70 && data[i + 3] > 120) red++;
    }
    return red > 40;
  });
  expect(await heart()).toBe(false);
  await scene.tap();
  await expect.poll(heart).toBe(true);
  await expect.poll(heart).toBe(false);
  await scene.press("Enter");
  await expect.poll(heart).toBe(true);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(canvas).toHaveCSS("opacity", "0");
  await expect(scene.locator("img")).toHaveCSS("opacity", "1");
  const eyes = () => page.locator(".login-art").evaluate((el) => getComputedStyle(el, "::after").opacity);
  await input(page, "password").focus();
  await expect.poll(eyes).toBe("1");
  await button(page, "显示密码").click();
  await input(page, "email").focus();
  await expect.poll(eyes).toBe("1");
  await button(page, "隐藏密码").click();
  await expect.poll(eyes).toBe("0");
  await link(page, "立即注册").click();
  await expect(page.locator("h1")).toHaveText("创建账号");
  await expect(canvas).toHaveCSS("opacity", "0");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(canvas).toHaveCSS("opacity", "1");
});

test("从登录切换到照护后，主体插画和小道具一起显示", async ({ page, family }) => {
  const user = await family();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/login");
  await expect(page.locator(".scene canvas")).toHaveCSS("opacity", "1");
  await input(page, "email").fill(user.email);
  await input(page, "password").fill(user.password);
  await button(page, "登录").click();
  const canvas = page.locator(".cover--care canvas");
  await expect(canvas).toHaveCSS("opacity", "1");

  // 即使分层失败，气泡也可能在动。抽样确认黄狗、蓝猫、红被子都已绘出。
  const colors = await canvas.evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    let yellow = 0, blue = 0, red = 0;
    for (let i = 0; i < data.length; i += 64) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (data[i + 3] < 125) continue;
      if (r > 160 && g > 125 && b < 90) yellow++;
      if (b > 160 && b > r + 70) blue++;
      if (r > 160 && g < 95 && b < 95) red++;
    }
    return { yellow, blue, red };
  });
  for (const value of Object.values(colors)) expect(value).toBeGreaterThan(400);
});
