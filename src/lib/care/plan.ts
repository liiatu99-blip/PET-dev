import type { CareTemplate } from "@/lib/pets/model";
import type { CareLog } from "@/lib/pets/history";

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function shanghaiTime(date: Date) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function dayOfWeek(day: string) {
  return new Date(day + "T00:00:00Z").getUTCDay() || 7;
}

export function isScheduled(task: CareTemplate, day: string) {
  if (!task.is_active) return false;
  if (task.schedule_cron === "weekly") return task.weekday === dayOfWeek(day);
  return task.schedule_cron === "daily" || task.schedule_cron === null;
}

// 以记录发生时的类型为准。按需记录可以出现在今天的流水中，但不能抵扣计划。
export function isPlanCompletion(log: CareLog, day: string) {
  return log.task_date === day && !log.voided_at && !log.on_demand;
}

export function dailyPlan(day: string, tasks: CareTemplate[], logs: CareLog[], petId: string) {
  const matches = (row: { pet_unit_id: string | null }) => !!row.pet_unit_id && (!petId || row.pet_unit_id === petId);
  const active = tasks.filter((task) => task.is_active && matches(task));
  const completed = logs.filter((log) => matches(log) && !log.voided_at && log.task_date === day);
  const done = new Set(completed.filter((log) => isPlanCompletion(log, day)).map((log) => log.template_id));
  const scheduled = active.filter((task) => isScheduled(task, day));
  const pending = scheduled.filter((task) => !done.has(task.id)).sort((a, b) =>
    (a.planned_time || "24:00").localeCompare(b.planned_time || "24:00"));
  return {
    active, pending, completed,
    total: scheduled.length,
    finished: scheduled.length - pending.length,
    custom: active.filter((task) => task.schedule_cron === "custom"),
    unplanned: active.filter((task) => task.schedule_cron === "weekly" && !task.weekday),
  };
}

export function quietNow(time: string, start: string, end: string) {
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export function logValue(log: CareLog) {
  if (log.value_number !== null) return [log.value_number, log.unit_label].filter((v) => v !== null).join(" ");
  return log.value_text || "已完成";
}
