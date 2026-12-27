"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { email?: string; error?: string; sent?: boolean };
export type FamilyState = { name?: string; channel?: string; error?: string };

function textField(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

const notConfigured = "账户服务还未配置，请稍后再试。";

export async function authenticate(
  mode: "login" | "register",
  _previous: AuthState,
  form: FormData,
): Promise<AuthState> {
  const email = textField(form, "email").trim();
  const password = textField(form, "password");
  if (mode !== "login" && mode !== "register") return { error: "请重新打开登录页。" };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { email, error: "请输入有效的邮箱地址。" };
  }
  if (!password) return { email, error: "请输入密码。" };
  if (mode === "register" && password.length < 6) {
    return { email, error: "密码至少需要 6 个字符。" };
  }

  const supabase = await createClient({ writable: true });
  if (!supabase) return { email, error: notConfigured };

  const origin = (await headers()).get("origin");
  const { data, error } = mode === "register"
    ? await supabase.auth.signUp({
        email, password,
        options: { emailRedirectTo: origin ? origin + "/auth/confirm" : undefined },
      })
    : await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (error.status === 429) return { email, error: "操作过于频繁，请稍后再试。" };
    switch (error.code) {
      case "invalid_credentials":
        return { email, error: "邮箱或密码不正确，请重新输入。" };
      case "email_not_confirmed":
        return { email, error: "请先打开邮箱，点击确认链接后再登录。" };
      case "user_already_exists":
      case "email_exists":
        return { email, error: "该邮箱已注册，请直接登录。" };
      case "weak_password":
        return { email, error: "密码强度不足，请尝试更长的字母、数字和符号组合。" };
      case "email_address_invalid":
        return { email, error: "这个邮箱地址无法使用，请检查后再试。" };
      case "signup_disabled":
        return { email, error: "暂时无法注册新账号，请稍后再试。" };
      default:
        return { email, error: "暂时无法连接账户服务，请稍后再试。" };
    }
  }
  if (!data.session) return { email, sent: true };

  revalidatePath("/", "layout");
  redirect("/");
}

export async function createFamily(_previous: FamilyState, form: FormData): Promise<FamilyState> {
  const name = textField(form, "name").trim();
  const channel = textField(form, "channel").trim();
  if (!name || [...name].length > 50) {
    return { name, channel, error: "请填写 1 至 50 个字符的家庭名称。" };
  }
  if ([...channel].length > 64) {
    return { name, channel, error: "渠道邀请码不能超过 64 个字符。" };
  }

  const supabase = await createClient({ writable: true });
  if (!supabase) return { name, channel, error: notConfigured };
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  // 身份来自数据库的 auth.uid()。家庭和首位户主必须在同一事务提交。
  const { error } = await supabase.rpc("create_household", {
    p_name: name,
    p_source_channel: channel || "direct",
  });
  if (error) {
    const message = error.code === "22023"
      ? "请检查家庭名称和渠道邀请码，去掉换行或特殊控制字符。"
      : "暂时无法创建家庭，请稍后重试。";
    return { name, channel, error: message };
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function signOut(): Promise<string> {
  const supabase = await createClient({ writable: true });
  if (supabase) {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return "退出失败，请稍后重试。";
  }
  revalidatePath("/", "layout");
  redirect("/login");
}
