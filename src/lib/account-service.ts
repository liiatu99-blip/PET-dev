import "server-only";
import { createClient as createIsolatedClient } from "@supabase/supabase-js";
import { readAccount } from "@/lib/account";
import { getPublicConfig } from "@/lib/supabase/config";
import type { Database } from "@/types/database";

// 验证密码和短码时使用一次性会话，绝不覆盖当前浏览器的登录身份。
export function isolatedAuth() {
  const config = getPublicConfig();
  if (!config) return null;
  return createIsolatedClient<Database>(config.url, config.key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  }).auth;
}

export const unavailable = "暂时连不上账号服务，请稍后再试。";
export const busy = "操作太频繁了，请稍后再试。";

export async function confirmPassword(form: FormData) {
  const account = await readAccount();
  if (!account?.email) return { error: "登录已过期，请重新登录。" } as const;
  const password = form.get("password");
  if (typeof password !== "string" || !password || password.length > 1024) {
    return { error: "请输入当前密码。" } as const;
  }
  const auth = isolatedAuth();
  if (!auth) return { error: unavailable } as const;
  const { data, error } = await auth.signInWithPassword({ email: account.email, password });
  if (error || data.user?.id !== account.userId || !data.session) {
    if (data.session) await auth.signOut({ scope: "local" });
    return { error: error?.status === 429 ? busy : error?.code === "invalid_credentials"
      ? "当前密码不正确，请再试一次。" : unavailable } as const;
  }
  return { auth, account } as const;
}
