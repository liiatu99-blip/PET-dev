import { claimLabel } from "@/lib/care/claims";
import { shanghaiTime } from "@/lib/care/plan";
import type { Database, Json } from "@/types/database";
import { grantState } from "./model";

type Snapshot = Database["public"]["Functions"]["handover_today"]["Returns"][number];
type Line = { title: string; time: string };
export type PendingLine = Line & { note: string; claim: string | null };
export type TodaySummary = {
  pet: string; caregiver: string; status: string; cutoff: string; updated: string; recheckAfter: number;
  recent: string | null; changed: string[]; completed: number;
  timed: PendingLine[]; flexible: PendingLine[]; family: Line[]; other: Line[]; friend: Line[];
};

function plan(input: Json) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("计划无效");
  const { title, time, scope, by, at, amount, unit, preparing, until, latest } = input;
  if (typeof title !== "string" || !(time === null || (typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) ||
    !(scope === "shared" || scope === "home" || scope === "changed") ||
    !(by === null || by === "family" || by === "friend" || by === "other") ||
    !(at === null || typeof at === "string") || !(amount === null || typeof amount === "number") ||
    !(unit === null || typeof unit === "string") || !(preparing === null || typeof preparing === "string") ||
    !(until === null || typeof until === "string") || typeof latest !== "boolean" ||
    (latest && by !== "friend")) throw new Error("交接任务无效");
  return { title, time, scope, by, at, amount, unit, preparing, until, latest } as const;
}

function clock(at: string) {
  return shanghaiTime(new Date(at)).time;
}

function recorded(title: string, amount: number | null, unit: string | null) {
  return amount === null ? title : [title, "·", amount, unit].filter((v) => v !== null).join(" ");
}

// 没有记录不说明没有做过。只说该找谁确认，不把授权前或截止后的任务归给朋友。
function checkWith(task: ReturnType<typeof plan>, slot: number | null, row: Snapshot) {
  if (task.scope === "home") return "未授权给这位朋友，家里核对";
  if (task.scope === "changed") return "安排已调整，家里核对";
  if (row.revoked_at) return "托管已撤销，家里核对";
  if (!row.claimed_at) return "朋友未接收，家里核对";
  if (slot !== null && slot >= Date.parse(row.expires_at)) return "托管结束后，家里核对";
  if (slot !== null && slot < Date.parse(row.claimed_at)) return "接收前的安排，家里核对";
  return task.preparing ? "家人已接手，请先核对" : "先和朋友核对";
}

export function summarizeToday(row: Snapshot): TodaySummary {
  const now = Date.parse(row.as_of);
  const { day, time } = shanghaiTime(new Date(now));
  const midnight = Date.parse(day + "T00:00:00+08:00");
  const cutoff = Math.min(Date.parse(row.expires_at), row.revoked_at ? Date.parse(row.revoked_at) : Infinity);
  const end = shanghaiTime(new Date(cutoff));
  const state = grantState(row, now);
  const result: TodaySummary = {
    pet: row.pet_name || "家庭档案", caregiver: row.caregiver_name,
    status: !row.claimed_at && state !== "待接收" ? state + " · 未接收" : state,
    cutoff: (end.day === day ? "" : end.day + " ") + end.time,
    updated: time, recheckAfter: Math.min(20000, midnight + 86400000 - now),
    recent: row.recent_title ? [
      row.recent_at && clock(row.recent_at), recorded(row.recent_title, row.recent_amount, row.recent_unit),
      row.recent_extra && "（随手记）",
    ].filter(Boolean).join(" ") : null,
    changed: row.changed, completed: 0, timed: [], flexible: [], family: [], other: [], friend: [],
  };
  function recheckAt(instant: number) {
    if (instant > now) result.recheckAfter = Math.min(result.recheckAfter, instant - now);
  }
  recheckAt(cutoff);
  if (!Array.isArray(row.plans)) throw new Error("交接清单无效");
  for (const input of row.plans) {
    const item = plan(input);
    if (item.by) {
      result.completed++;
      // 最近回执已单独展示。按数据库比对出的同一笔去重，不合并同名同量的不同任务。
      if (!item.latest) result[item.by].push({ time: item.at ? clock(item.at) : "", title: recorded(item.title, item.amount, item.unit) });
      continue;
    }
    const slot = item.time ? Date.parse(day + "T" + item.time + ":00+08:00") : null;
    const group = item.time ? result.timed : result.flexible;
    if (item.until) recheckAt(Date.parse(item.until));
    group.push({ title: item.title, time: item.time ?? "", note: checkWith(item, slot, row),
      claim: item.until ? claimLabel({ preparing: item.preparing, expires_at: item.until }) : null });
  }
  result.timed.sort((a, b) => a.time.localeCompare(b.time));
  for (const done of [result.family, result.friend, result.other]) done.sort((a,b) => b.time.localeCompare(a.time));
  return result;
}
