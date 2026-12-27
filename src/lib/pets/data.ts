import "server-only";
import { notFound } from "next/navigation";
import { requireFamily } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import { isId } from "./model";

export async function familyData() {
  const { userId, household } = await requireFamily();
  const db = await createClient();
  if (!db) throw new Error("账户服务不可用。");
  return { db, home: household.id, userId };
}
type Context = Awaited<ReturnType<typeof familyData>>;

const summaryColumns = "id, revision, unit_type, name, species, breed, avatar_url, current_habitat_id";

// 固定次序逐页读取，避免历史或名单在 API 默认行数上限处被截断。
export async function allRows<T>(query: (start: number, end: number) =>
  PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>) {
  const rows: T[] = [];
  for (;;) {
    const { data, error, count } = await query(rows.length, rows.length + 199);
    if (error || !data) throw new Error("暂时无法读取档案。");
    rows.push(...data);
    if (!data.length || rows.length >= (count ?? Infinity)) return rows;
  }
}

export async function petById({ db, home }: Context, id: string) {
  if (!isId(id)) notFound();
  const { data, error } = await db.from("pet_units")
    .select("id, revision, unit_type, name, species, breed, avatar_url, current_habitat_id, public_bio, private_medical_notes, birth_date, estimated_birth, sex, neutered, arrived_on, group_size")
    .eq("household_id", home).eq("id", id).maybeSingle();
  if (error) throw new Error("暂时无法读取档案。");
  if (!data) notFound();
  return data;
}

export function listPets({ db, home }: Context, habitatId?: string) {
  return allRows((start, end) => {
    let query = db.from("pet_units").select(summaryColumns, { count: "exact" }).eq("household_id", home);
    if (habitatId) query = query.eq("current_habitat_id", habitatId).neq("unit_type", "habitat");
    return query.order("created_at", { ascending: false }).order("id").range(start, end);
  });
}

// 每张卡只带回最近一次有效称重，避免多宠家庭逐只查历史。
export function listPetCards({ db, home }: Context) {
  return allRows((first, last) => db.from("pet_units")
    .select(`${summaryColumns},birth_date,estimated_birth,group_size,care_logs!care_logs_pet_unit_id_fkey(value_number,unit_label)`,
      { count: "exact" })
    .eq("household_id", home)
    .eq("care_logs.measurement", "weight").is("care_logs.voided_at", null)
    .order("created_at", { referencedTable: "care_logs", ascending: false })
    .order("logged_at", { referencedTable: "care_logs", ascending: false })
    .order("id", { referencedTable: "care_logs" }).limit(1, { referencedTable: "care_logs" })
    .order("created_at", { ascending: false }).order("id").range(first, last));
}

export function listHabitats({ db, home }: Context) {
  return allRows((start, end) => db.from("pet_units").select("id, name", { count: "exact" })
    .eq("household_id", home).eq("unit_type", "habitat").order("name").order("id").range(start, end));
}

// 编辑环境时只取成员数来选择插画，不加载成员的头像和其他资料。
export async function habitatMemberCount({ db, home }: Context, id: string) {
  const { count, error } = await db.from("pet_units").select("id", { count: "exact", head: true })
    .eq("household_id", home).eq("current_habitat_id", id).neq("unit_type", "habitat");
  if (error) throw new Error("暂时无法读取环境成员数。");
  return count ?? 0;
}

export function listTemplates({ db, home }: Context, id: string) {
  return allRows((start, end) => db.from("care_templates").select("*", { count: "exact" })
    .eq("household_id", home).eq("pet_unit_id", id).order("created_at").order("id").range(start, end));
}

export function listTransfers({ db }: Context, id: string) {
  // 该表没有 household_id，通过已验证的对象 ID 和原表的 RLS 读取。
  return allRows((start, end) => db.from("unit_transfers")
    .select("id, from_habitat_id, to_habitat_id, note, transferred_at", { count: "exact" })
    .eq("pet_unit_id", id).order("transferred_at", { ascending: false, nullsFirst: false })
    .order("id").range(start, end));
}

export const logColumns = "id, pet_unit_id, template_id, task_date, value_text, value_number, habitat_snapshot_id, created_at, executor_name, executor_user_id, template_title, unit_label, habitat_name, record_type, voided_at, superseded_by, logged_at, on_demand, measurement, handover_grant_id" as const;

export function listLogs({ db, home }: Context, id: string) {
  return allRows((start, end) => db.from("care_logs")
    .select(logColumns, { count: "exact" })
    .eq("household_id", home).eq("pet_unit_id", id)
    .order("created_at", { ascending: false, nullsFirst: false })
    .order("logged_at", { ascending: false, nullsFirst: false }).order("id").range(start, end));
}

export async function recentWeights({ db, home }: Context, id: string) {
  const { data, error } = await db.from("care_logs")
    .select("value_number, unit_label, task_date, created_at")
    .eq("household_id", home).eq("pet_unit_id", id).eq("measurement", "weight").is("voided_at", null)
    .order("created_at", { ascending: false }).order("logged_at", { ascending: false }).order("id").limit(2);
  if (error) throw new Error("暂时无法查看体重。");
  return data;
}
