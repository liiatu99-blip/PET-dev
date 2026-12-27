import { defineConfig } from "@playwright/test";
import { assertLocal } from "./tests/local-db";

const baseURL = process.env.PAW_TEST_URL ?? "http://127.0.0.1:3000";
assertLocal(baseURL);

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: "**/._*",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: "list",
  use: {
    baseURL, locale: "zh-CN", viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true, timezoneId: "Asia/Shanghai",
  },
  projects: [
    // 完整 Chromium 才能在无界面模式授予通知权限并检查真实的通知中心记录。
    { name: "chromium", use: { browserName: "chromium", channel: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
