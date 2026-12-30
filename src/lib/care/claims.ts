import type { TableRow } from "@/types/database";
import type { CareTemplate } from "@/lib/pets/model";
import { isScheduled, shanghaiTime } from "./plan";

type ClaimRow = Pick<TableRow<"care_claims">, "claim_id" | "template_id" | "template_revision" | "expires_at">;
type Member = Pick<TableRow<"household_members">, "user_id" | "role" | "display_name"> & { care_claims: ClaimRow[] };
export type CareClaim = ClaimRow & { mine: boolean; preparing: string | null };
export type CareTeam = { shared: boolean; claims: CareClaim[] };

// 成员编号只在服务端比较。到时后不再显示接手人，保留编号让下一位明确核对。
export function careTeam(people: Member[], user: string, now: number): CareTeam {
  if (people.length < 2) return { shared: false, claims: [] };
  const claims = people.flatMap((person) => person.care_claims.map((row) => {
    const active = Date.parse(row.expires_at) > now;
    const mine = active && person.user_id === user;
    const name = person.display_name || (person.role === "owner" ? "户主" : "家人");
    return { ...row, mine, preparing: active ? (mine ? "你" : name) : null };
  }));
  return { shared: true, claims };
}

export function claimDeadline(team: CareTeam | null, now: number) {
  const end = team?.claims.reduce((first, c) => c.preparing ? Math.min(first, Date.parse(c.expires_at)) : first, Infinity);
  return end && Number.isFinite(end) ? Math.max(0, end - now) : undefined;
}

export function currentClaims(team: CareTeam | null, tasks: CareTemplate[], day: string) {
  const rows = new Map(team?.claims.map((row) => [row.template_id, row]));
  const result = new Map<string, CareClaim>();
  for (const task of tasks) {
    const row = rows.get(task.id);
    if (row && row.template_revision === task.revision && isScheduled(task, day)) result.set(task.id, row);
  }
  return result;
}

export function claimLabel(claim: Pick<CareClaim, "preparing" | "expires_at">) {
  if (!claim.preparing) return "接手已超时，先确认是否已做";
  const { time } = shanghaiTime(new Date(claim.expires_at));
  return claim.preparing + "正在准备 · " + (time === "00:00" ? "零点" : time) + "前有效";
}
