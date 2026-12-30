"use server";

import { revalidatePath } from "next/cache";
import { requireFamily } from "@/lib/account";
import { endedGrants, grantsWithReceipts, handPageSize } from "@/lib/handover/data";
import { familyData } from "@/lib/pets/data";
import { beijingInstant, field, InputError } from "@/lib/pets/input";
import { isId } from "@/lib/pets/model";
import { createClient } from "@/lib/supabase/server";

export type HandoverResult = { error: string } | { success: true; token?: string };

async function ownerPage(home: string, page: number) {
  const { household, role } = await requireFamily();
  if (role !== "owner" || household.id !== home || !Number.isSafeInteger(page) ||
    page < 0 || !Number.isSafeInteger((page + 1) * handPageSize)) {
    throw new Error("请核对当前家庭和页码。");
  }
  return familyData();
}

export async function readEnded(home: string, page: number) {
  const { data, error } = await endedGrants(await ownerPage(home, page), page);
  if (error) throw new Error("暂时无法读取托管历史。");
  return data;
}

export async function readReceipts(home: string, grant: string, page: number) {
  const ctx = await ownerPage(home, page);
  if (typeof grant !== "string" || !isId(grant)) throw new Error("请选择托管。");
  const { data, error } = await grantsWithReceipts(ctx, page).eq("id", grant).single();
  if (error) throw new Error("暂时无法读取照护回执。");
  return data;
}

function selected(form: FormData) {
  const tasks: string[] = [];
  const versions: string[] = [];
  for (const entry of form.getAll("tasks")) {
    const [id, version, extra] = String(entry).split(":");
    if (!id || !version || extra !== undefined || !isId(id) || !isId(version) || tasks.includes(id)) {
      throw new InputError("请重新选择任务。");
    }
    tasks.push(id);
    versions.push(version);
  }
  if (!tasks.length) throw new InputError("至少勾选一项照护任务。");
  return { p_tasks: tasks, p_versions: versions };
}

export async function updateHandover(form: FormData): Promise<HandoverResult> {
  const { household, role } = await requireFamily();
  const db = await createClient({ writable: true });
  const home = household.id;
  if (!db || role !== "owner" || form.get("home") !== home) return { error: "仅当前家庭的户主可以管理托管。" };
  try {
    const action = form.get("action");
    if (action === "issue") {
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return { error: "托管服务尚未配置，暂时无法签发链接。" };
      const pet = field(form, "pet", 36, "档案", true);
      if (!isId(pet)) return { error: "请选择当前家庭的档案。" };
      const caregiver = field(form, "caregiver", 24, "照护人称呼", true);
      const until = beijingInstant(field(form, "until", 16, "结束时间", true));
      if (Date.parse(until) <= Date.now()) return { error: "结束时间需要晚于当前时间。" };
      const { data, error } = await db.rpc("issue_handover", {
        p_home: home, p_pet: pet, p_caregiver: caregiver, p_until: until,
        p_pet_name: field(form, "name", 100, "档案名称", true),
        p_species: field(form, "species", 100, "物种", true),
        p_instructions: field(form, "instructions", 500, "叮嘱") || null, ...selected(form),
      });
      if (error || !data) return { error: ["PT409", "PT400"].includes(error?.code ?? "") ? error!.message
        : "未能生成链接，请刷新后检查档案和任务。" };
      revalidatePath("/profile/handover");
      return { success: true, token: data };
    }
    const grant = field(form, "grant", 36, "托管", true);
    const log = field(form, "log", 36, "记录");
    if (!isId(grant) || !(action === "revoke" || (action === "void" && isId(log)))) {
      return { error: "请选择要撤销的托管或记录。" };
    }
    const { error } = action === "revoke"
      ? await db.rpc("revoke_handover", { p_home: home, p_grant: grant })
      : await db.rpc("void_handover_log", { p_home: home, p_grant: grant, p_log: log });
    if (error) return { error: "暂时无法撤销，请刷新后再试。" };
    revalidatePath("/profile/handover");
    if (action === "void") {
      revalidatePath("/");
      revalidatePath("/pets/[id]", "page");
    }
    return { success: true };
  } catch (error) {
    return { error: error instanceof InputError ? error.message : "暂时无法保存，请刷新确认托管状态。" };
  }
}
