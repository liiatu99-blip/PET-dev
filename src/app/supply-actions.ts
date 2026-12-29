"use server";

import { revalidatePath } from "next/cache";
import { requireFamily } from "@/lib/account";
import { supplyArgs } from "@/lib/supplies/model";
import { createClient } from "@/lib/supabase/server";

export async function changeSupply(form: FormData): Promise<{ error?: string }> {
  const { household, userId } = await requireFamily();
  const parsed = supplyArgs(form, household.id, userId);
  if ("error" in parsed) return parsed;
  const db = await createClient({ writable: true });
  if (!db) return { error: "账户服务暂不可用。" };
  const { error } = await db.rpc("change_supply", parsed.args);
  if (error && error.code !== "PT409" && error.code !== "23505") {
    if (error.code === "42501") return { error: "家庭关系已变更，请刷新后核对。" };
    if (error.code === "22023") return { error: "请核对用品、价格和提醒时间。" };
    return { error: "暂时无法确认是否保存，请联网核对补货单。" };
  }
  revalidatePath("/");
  revalidatePath("/supplies");
  if (error?.code === "23505") return { error: "家里已有同名同规格的用品，看看原来那一条吧。" };
  if (error) return { error: "家人刚更新了补货单，请核对最新状态。" };
  return {};
}
