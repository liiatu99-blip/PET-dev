import "server-only";
import type { familyData } from "@/lib/pets/data";

type Context = Awaited<ReturnType<typeof familyData>>;
const fields = "id,caregiver_name,expires_at,created_at,revoked_at,claimed_at,pet_unit_id,pet_name,instructions,allowed_template_ids,template_titles,template_revisions,species,unit_type";
const receipts = "id,handover_grant_id,template_title,value_text,value_number,unit_label,created_at,voided_at";
export const handPageSize = 10;

export function endedBefore(now: string) {
  return `revoked_at.not.is.null,expires_at.lte.${now}`;
}

// 同一次关联查询按授权分别限量。已撤销的记录可追溯，但不计入有效数。
export function grantsWithReceipts({ db, home }: Context, page: number) {
  const start = page * handPageSize;
  return db.from("handover_grants").select(
    `${fields},entries:care_logs(${receipts}),valid:care_logs(count),total:care_logs(count)`, { count: "exact" })
    .eq("household_id", home).not("pet_unit_id", "is", null)
    .eq("entries.household_id", home).eq("total.household_id", home)
    .eq("valid.household_id", home).is("valid.voided_at", null)
    .order("created_at", { referencedTable: "entries", ascending: false, nullsFirst: false })
    .order("id", { referencedTable: "entries" })
    .range(start, start + handPageSize - 1, { referencedTable: "entries" });
}

export function endedGrants({ db, home }: Context, page: number) {
  const start = page * handPageSize;
  return db.from("handover_grants").select(fields)
    .eq("household_id", home).not("pet_unit_id", "is", null).or(endedBefore(new Date().toISOString()))
    .order("created_at", { ascending: false, nullsFirst: false }).order("id")
    .range(start, start + handPageSize - 1);
}
