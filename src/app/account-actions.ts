"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { busy, confirmPassword, isolatedAuth, unavailable } from "@/lib/account-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isId } from "@/lib/pets/model";

export type AccountState = { error?: string; sent?: boolean; email?: string };

function value(form: FormData, key: string) {
  const raw = form.get(key);
  return typeof raw === "string" ? raw : "";
}

function checkNew(form: FormData) {
  const password = value(form, "new_password");
  if (password.length < 8 || password.length > 128) return "新密码需要 8 至 128 个字符。";
  if (password !== form.get("repeat")) return "两次输入的新密码不同。";
  return null;
}

function changeError(code?: string) {
  if (code === "same_password") return "新密码不能和原来的密码相同。";
  if (code === "weak_password") return "密码强度不足，请换一个更长的密码。";
  return "无法更新密码，请稍后再试。";
}

export async function recoverAccount(_state: AccountState, form: FormData): Promise<AccountState> {
  const email = value(form, "email").trim();
  const auth = isolatedAuth();
  if (!auth) return { error: unavailable };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { email, error: "请填写有效的邮箱。" };
  if (form.get("intent") === "send") {
    const { error } = await auth.resetPasswordForEmail(email);
    // 邮箱存在与否给予相同提示。系统不可用时不误报成功。
    if (error && (!error.status || error.status >= 500)) return { email, error: unavailable };
    return { sent: true, email };
  }
  const again = { sent: true, email };
  const token = value(form, "code").trim();
  if (!/^\d{6,10}$/.test(token)) return { ...again, error: "请填入邮件里的数字验证码。" };
  const issue = checkNew(form);
  if (issue) return { ...again, error: issue };
  const { data, error } = await auth.verifyOtp({ email, token, type: "recovery" });
  if (error || !data.session) return { ...again, error: error?.status === 429 ? busy : "验证码有误或已过期，请检查或重新获取。" };
  const result = await auth.updateUser({ password: value(form, "new_password") });
  await auth.signOut({ scope: result.error ? "local" : "global" });
  if (result.error) return { email, error: changeError(result.error.code) + "请重新获取验证码。" };
  redirect("/login?updated=password");
}

export async function updatePassword(_state: AccountState, form: FormData): Promise<AccountState> {
  const issue = checkNew(form);
  if (issue) return { error: issue };
  const verified = await confirmPassword(form);
  if (!verified.auth) return { error: verified.error };
  const { error } = await verified.auth.updateUser({ password: value(form, "new_password") });
  await verified.auth.signOut({ scope: error ? "local" : "global" });
  if (error) return { error: changeError(error.code) };
  const db = await createClient({ writable: true });
  await db?.auth.signOut({ scope: "local" });
  revalidatePath("/", "layout");
  redirect("/login?updated=password");
}

export async function closeAccount(_state: AccountState, form: FormData): Promise<AccountState> {
  const effect = value(form, "effect");
  const successor = value(form, "successor");
  if (effect === "transfer" && !isId(successor)) return { error: "请先选择一位家人接任户主。" };
  const phrase = effect === "solo" ? "注销并删除家庭" : "确认注销";
  if (value(form, "confirmation").trim() !== phrase) return { error: "请完整输入“" + phrase + "”。" };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return { error: unavailable };
  const verified = await confirmPassword(form);
  if (!verified.auth) return { error: verified.error };
  const { account } = verified;
  await verified.auth.signOut({ scope: "local" });
  const home = account.membership?.households.id ?? null;
  if (account.userId !== value(form, "shown_user") || (home ?? "") !== value(form, "home")) {
    return { error: "账号或家庭已变化，请刷新后重新确认。" };
  }
  // 账户 ID 只来自服务端验证过的会话。数据库持锁重新检查确认页的操作范围和接任人。
  const { error } = await createAdminClient().rpc("close_pet_account", {
    p_user: account.userId, p_home: home, p_effect: effect, p_successor: successor || null,
  });
  if (error) return { error: error.code === "PT409" ? "家庭成员已变化，请刷新后重新确认。" : "无法确认注销结果，请重新登录后核对。" };
  const db = await createClient({ writable: true });
  await db?.auth.signOut({ scope: "local" });
  revalidatePath("/", "layout");
  redirect("/login?updated=closed");
}
