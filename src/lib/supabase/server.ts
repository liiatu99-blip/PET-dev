import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { getPublicConfig } from "./config";

// 每次请求都创建独立的客户端。只在服务端操作和路由处理器中允许写入 Cookie。
export async function createClient({ writable = false } = {}) {
  const config = getPublicConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient<Database>(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(updates) {
        // 服务端组件只读，过期会话已在 proxy 中刷新。
        if (!writable) return;
        for (const { name, value, options } of updates) jar.set(name, value, options);
      },
    },
  });
}
