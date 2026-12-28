"use server";

import { familyInvite } from "@/lib/family-invite";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readAccount, requireFamily } from "@/lib/account";
import { isId } from "@/lib/pets/model";
import { createClient } from "@/lib/supabase/server";

function invalidName(name: string) {
  return !name || [...name].length > 16 || /\p{Cc}/u.test(name) || ["户主", "家人"].includes(name);
}

function problem(error: { code: string; message: string }) {
  if (error.code === "PT409") return error.message;
  if (error.code === "23505") return "家里已有这个称呼，请换一个。";
  if (error.code === "42501") return "家庭关系已改变，请刷新页面。";
  return "暂时无法操作，请稍后再试。";
}

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export type Joining = { error?: string; family?: string; invite?: string };

export async function joinFamily(_state: Joining, form: FormData): Promise<Joining> {
  const account = await readAccount();
  if (!account) redirect("/login");
  if (account.membership) redirect("/");
  const db = await createClient({ writable: true });
  if (!db) return { error: "账户服务暂不可用。" };
  const code = familyInvite(text(form, "code"));
  const id = text(form, "invite");
  const alias = text(form, "alias");
  if (!code || (id && !isId(id))) return { error: "请填写户主发来的完整家庭邀请码。" };
  // 前一步的家庭信息由客户端保留用于错误重试，权限只由数据库按邀请码和邀请标识决定。
  if (id && invalidName(alias)) return { ..._state, error: "请填写 1 至 16 个字的称呼，避开“户主”和“家人”。" };
  const { data, error } = await db.rpc("join_family", { p_code: code, p_confirm: id || null, p_name: alias || null }).single();
  if (error) return { ...(error.code === "23505" ? _state : {}), error: problem(error) };
  if (!id) return { family: data.family_name, invite: data.invite_id };
  revalidatePath("/", "layout");
  redirect("/");
}

export type FamilyResult = { error?: string; code?: string; until?: string };

export async function updateFamily(form: FormData): Promise<FamilyResult> {
  const { household, userId, role } = await requireFamily();
  const db = await createClient({ writable: true });
  if (!db) return { error: "账户服务暂不可用。" };
  const action = text(form, "action");
  const id = text(form, "id");
  if (text(form, "home") !== household.id) return { error: "请刷新后核对家庭。" };
  if (action === "issue" || action === "revoke") {
    if (role !== "owner" || (action === "revoke" && !isId(id))) return { error: "请由户主操作。" };
    const { data, error } = await db.rpc("family_invitation", {
      p_home: household.id, p_action: action, p_expected: id || null,
    }).maybeSingle();
    revalidatePath("/profile");
    if (error) return { error: problem(error) };
    return data?.code ? { code: data.code, until: data.expires_at } : {};
  }
  if (action !== "rename" && action !== "remove") return { error: "请重新选择操作。" };
  const name = text(form, "alias");
  if (action === "rename" && invalidName(name)) return { error: "请填写 1 至 16 个字的称呼，避开“户主”和“家人”。" };
  if (!isId(id) || (id !== userId && (role !== "owner" || action === "rename"))) {
    return { error: "无法修改这名成员。" };
  }
  const { error } = await db.rpc("change_member", {
    p_home: household.id, p_member: id, p_action: action, p_name: name || null,
  });
  if (error) return { error: problem(error) };
  revalidatePath("/", "layout");
  return {};
}
