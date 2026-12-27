import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

// 仅限托管、复验后的注销和系统通知服务。常规登录、建家和查询不得调用。
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("尚未配置服务端密钥。");
  return createClient<Database>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
