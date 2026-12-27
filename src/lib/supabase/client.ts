"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { getPublicConfig } from "./config";

export function createClient() {
  const config = getPublicConfig();
  if (!config) throw new Error("尚未配置账户服务。");
  return createBrowserClient<Database>(config.url, config.key);
}
