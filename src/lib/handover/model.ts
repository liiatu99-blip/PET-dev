import { dayOfWeek, shanghaiTime } from "@/lib/care/plan";
import type { Json, TableRow } from "@/types/database";
import type { RecordType, UnitType } from "@/lib/pets/model";

export type Grant = Pick<TableRow<"handover_grants">, "id" | "caregiver_name" | "expires_at" |
  "created_at" | "revoked_at" | "claimed_at" | "pet_unit_id" | "pet_name" | "instructions" |
  "allowed_template_ids" | "template_titles" | "template_revisions" | "species" | "unit_type">;
export type HandLog = Pick<TableRow<"care_logs">, "id" | "handover_grant_id" | "template_title" |
  "unit_label" | "value_number" | "value_text" | "created_at" | "voided_at">;
export type HandPet = Pick<TableRow<"pet_units">, "id" | "name" | "species" | "unit_type" | "breed">;
export type HandTask = {
  id: string; title: string; type: RecordType; unit: string | null; cycle: "daily" | "weekly" | "custom";
  time: string | null; weekday: number | null; done: string | null; own: number;
};
type Invitation = { caregiver: string; expires: string };
export type Session = Invitation & ({ accepted: false } | {
  accepted: true; pet: string; species: string; unitType: UnitType;
  day: string; instructions: string | null; tasks: HandTask[];
});

// 比较北京时间的日期文字。恰好在计划日零点截止时，当天没有可执行的时间。
export function includesWeekday(weekday: number, day: string, until: string) {
  const offset = (weekday - dayOfWeek(day) + 7) % 7;
  const next = new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
  return until > next + "T00:00";
}

export function grantState(grant: Pick<Grant, "revoked_at" | "claimed_at" | "expires_at">, now: number) {
  if (grant.revoked_at) return "已撤销";
  if (Date.parse(grant.expires_at) <= now) return "已到期";
  return grant.claimed_at ? "托管中" : "待接收";
}

// 授权区间与今天有交集。实际范围还会在数据库按查询时刻复核。
export function hasToday(grant: Pick<Grant, "created_at" | "expires_at" | "revoked_at">, now: number) {
  const start = Date.parse(shanghaiTime(new Date(now)).day + "T00:00:00+08:00");
  return !!grant.created_at && Date.parse(grant.created_at) <= now && Date.parse(grant.expires_at) > start
    && (!grant.revoked_at || Date.parse(grant.revoked_at) > start);
}

// RPC 返回 jsonb。逐项校验并组装允许交给浏览器的字段，不透传任意对象。
function object(value: Json | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("托管信息无效。");
  return value;
}

function text(value: Json | undefined) {
  if (typeof value !== "string") throw new Error("托管字段无效。");
  return value;
}

function optional(value: Json | undefined) {
  return value === null ? null : text(value);
}

export function readSession(value: Json): Session {
  const row = object(value);
  const info = { caregiver: text(row.caregiver), expires: text(row.expires) };
  if (row.accepted === false) return { ...info, accepted: false };
  const unitType = row.unitType;
  if (!Array.isArray(row.tasks) || row.accepted !== true ||
      (unitType !== "individual" && unitType !== "group" && unitType !== "habitat")) throw new Error("托管信息无效。");
  const tasks = row.tasks.map((input): HandTask => {
    const t = object(input);
    const { type, cycle, weekday, own } = t;
    if ((type !== "number" && type !== "boolean" && type !== "text") ||
        (cycle !== "daily" && cycle !== "weekly" && cycle !== "custom") ||
        (weekday !== null && typeof weekday !== "number") || typeof own !== "number") throw new Error("托管任务无效。");
    return { id: text(t.id), title: text(t.title), type, cycle, weekday, own,
      unit: optional(t.unit), time: optional(t.time), done: optional(t.done) };
  });
  return { ...info, accepted: true, unitType, tasks, pet: text(row.pet), species: text(row.species),
    day: text(row.day), instructions: optional(row.instructions) };
}
