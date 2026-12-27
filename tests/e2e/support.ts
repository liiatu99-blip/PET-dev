import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { expect, test as base, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { assertLocal, cleanupFamilies, localDatabase } from "../local-db";

export function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("请配置本机 Supabase 的公开地址和公钥。");
  assertLocal(url);
  return createClient<Database>(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

type Family = { api: ReturnType<typeof client>; home: string; uid: string; email: string; password: string };

export const test = base.extend<{ family: (unassigned?: boolean) => Promise<Family> }>({
  family: async ({}, runWithFamily) => {
    const db = localDatabase();
    await db.connect();
    const emails: string[] = [];
    const source = "e2e-" + randomUUID();
    try {
      await runWithFamily(async (unassigned) => {
        const email = `pet-m2-${randomUUID()}@example.com`;
        const password = `Test-${randomUUID()}`;
        emails.push(email);
        const api = client();
        const result = await api.auth.signUp({ email, password });
        if (result.error) throw result.error;
        if (!result.data.session) throw new Error("请在本地测试库中启用邮箱自动确认。");
        const uid = result.data.session.user.id;
        if (unassigned) return { api, home: "", uid, email, password };
        const { data: home, error } = await api.rpc("create_household", { p_name: "年糕一家", p_source_channel: source });
        if (error || !home) throw error ?? new Error("测试建家失败。");
        return { api, home, uid, email, password };
      });
    } finally {
      // 仅删除本用例用独立渠道标识及随机邮箱创建的测试数据。
      try {
        await cleanupFamilies(db, source, emails);
      } finally {
        await db.end();
      }
    }
  },
});

export { expect };

export function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
export function link(page: Page, name: string) {
  return page.getByRole("link", { name, exact: true });
}
export function input(page: Page, name: string) {
  return page.locator(`[name="${name}"]`);
}

export async function login(page: Page, user: Family) {
  await page.goto("/login");
  await input(page, "email").fill(user.email);
  await input(page, "password").fill(user.password);
  await button(page, "登录").click();
  await expect(page.locator("h1")).toHaveText("照护");
  await link(page, "档案").click();
  await expect(page).toHaveTitle("档案 · PET");
  await expect(page.locator("h1")).toHaveText("档案");
}

export async function capture(page: Page, label: string) {
  await expect(page.locator("main")).not.toBeEmpty();
  await expect(page.locator("[data-nextjs-dialog], [data-nextjs-error-overlay]")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  const heights = await page.locator(".pets select:visible").evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().height));
  expect(heights.every((height) => height >= 44)).toBe(true);
  const dest = process.env.PAW_E2E_DIR;
  if (!dest) return;
  await mkdir(dest, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    // WebKit 不加载视口外的懒加载头像，对这些图片等待 decode 会一直挂起。
    const visible = Array.from(document.images).filter((img) => {
      const box = img.getBoundingClientRect();
      return img.loading !== "lazy" || (box.bottom > 0 && box.top < innerHeight && box.width > 0);
    });
    await Promise.all(visible.map((img) => img.decode()));
  });
  await page.screenshot({ path: join(dest, test.info().project.name + "-" + label + ".png"), animations: "disabled" });
}

export async function createUnit(page: Page, type: string, name: string, species: string, habitat?: string) {
  await link(page, "新建档案").click();
  await button(page, type).click();
  await input(page, "name").fill(name);
  await button(page, species).click();
  if (habitat) await input(page, "current_habitat_id").selectOption(habitat);
  if (type === "环境") await expect(input(page, "current_habitat_id")).toHaveCount(0);
  await button(page, "保存档案").click();
  await expect(page.getByText("档案已保存")).toBeVisible();
  await expect(page.locator("h1")).toHaveText(name);
  return new URL(page.url()).pathname.split("/").pop()!;
}

export async function addTemplate(page: Page, title: string, kind: "number" | "boolean" | "text",
  unit = "", cycle = "daily") {
  await button(page, "新增模板").click();
  await input(page, "title").fill(title);
  await input(page, "field_type").selectOption(kind);
  if (kind === "number") await input(page, "unit_label").fill(unit);
  else await expect(input(page, "unit_label")).toHaveCount(0);
  await input(page, "schedule_cron").selectOption(cycle);
  await button(page, "保存模板").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "编辑" + title)).toBeVisible();
}
