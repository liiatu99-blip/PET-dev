import "server-only";
import { supplySummary } from "@/lib/supplies/data";
import type { SupplySummary } from "@/lib/supplies/model";
import { createHash } from "node:crypto";
import { allRows, type familyData, logColumns } from "@/lib/pets/data";
import type { Pet, CareTemplate } from "@/lib/pets/model";
import { careTeam, type CareTeam } from "./claims";

type Context = Awaited<ReturnType<typeof familyData>>;

export function dailyTasks({ db, home }: Context, { includeInactive = false } = {}) {
  return allRows((first, last) => {
    let query = db.from("care_templates").select("*", { count: "exact" })
      .eq("household_id", home).not("pet_unit_id", "is", null);
    // 停用的模板不能安排新任务，已生成的记录仍允许本人更正。
    if (!includeInactive) query = query.eq("is_active", true);
    return query.order("created_at").order("id").range(first, last);
  });
}

export function dailyLogs({ db, home }: Context, day: string) {
  return allRows((first, last) => db.from("care_logs").select(logColumns, { count: "exact" })
    .eq("household_id", home).eq("task_date", day).is("voided_at", null)
    .order("created_at", { ascending: false }).order("id").range(first, last));
}

// 一次关联读取同时判断是否多人家庭，不为每个模板单独取成员名。
export async function dailyTeam({ db, home, userId }: Context, day: string): Promise<CareTeam | null> {
  try {
    const people = await allRows((from, to) => db.from("household_members")
      .select("user_id,display_name,role,care_claims(claim_id,template_id,template_revision,expires_at)", { count: "exact" })
      .eq("household_id", home).eq("care_claims.task_date", day).order("user_id")
      .order("template_id", { referencedTable: "care_claims" }).range(from, to));
    return careTeam(people, userId, Date.now());
  } catch {
    // 接手信息不可用时仍要允许记录已经发生的照护。
    return null;
  }
}

// 仅比较清单变化。定时检查不读取家庭的照片、照护值和病历。
export function signature(ctx: Context, day: string, units: Pick<Pet, "id" | "revision">[],
  tasks: Pick<CareTemplate, "id" | "revision">[], logs: { id: string }[], supplies: SupplySummary | null, team: CareTeam | null) {
  const items = [ctx.home, ctx.userId, day, supplies, team, units.map(({ id, revision }) => [id, revision]),
    tasks.map(({ id, revision }) => [id, revision]), logs.map(({ id }) => id)];
  return createHash("sha256").update(JSON.stringify(items)).digest("hex");
}

export async function checkDay(ctx: Context, day: string) {
  const { db, home } = ctx;
  const [units, tasks, logs, supplies, team] = await Promise.all([
    allRows((first, last) => db.from("pet_units").select("id, revision", { count: "exact" })
      .eq("household_id", home).order("created_at", { ascending: false }).order("id").range(first, last)),
    allRows((first, last) => db.from("care_templates").select("id, revision", { count: "exact" })
      .eq("household_id", home).not("pet_unit_id", "is", null)
      .order("created_at").order("id").range(first, last)),
    allRows((first, last) => db.from("care_logs").select("id", { count: "exact" })
      .eq("household_id", home).eq("task_date", day).is("voided_at", null)
      .order("created_at", { ascending: false }).order("id").range(first, last)),
    supplySummary(ctx, day), dailyTeam(ctx, day),
  ]);
  return signature(ctx, day, units, tasks, logs, supplies, team);
}
