import type { CareTemplate } from "@/lib/pets/model";
import { dayOfWeek, shanghaiTime } from "./plan";

type Slot = { time: string; weekday: number | null };

export function calendarSlots(tasks: CareTemplate[]): Slot[] {
  const slots = new Map<string, Slot>();
  for (const task of tasks) {
    if (!task.is_active || !task.planned_time || task.schedule_cron === "custom") continue;
    const time = task.planned_time.slice(0, 5);
    const weekday = task.schedule_cron === "weekly" ? task.weekday : null;
    if (task.schedule_cron === "weekly" && !weekday) continue;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    slots.set(`${weekday ?? "daily"}-${time}`, { time, weekday });
  }
  return [...slots.values()].filter(({ time, weekday }) => !weekday || !slots.has("daily-" + time))
    .sort((a, b) => a.time.localeCompare(b.time) || (a.weekday ?? 0) - (b.weekday ?? 0));
}

function stamp(time: number) {
  return new Date(time).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
}

// 只导出提醒时刻。不包含档案、姓名、模板标题或用户标识。UTC 起点对应北京时间。
export function reminderCalendar(slots: Slot[], now: Date) {
  const { day } = shanghaiTime(now);
  const today = dayOfWeek(day);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PET//Family care//ZH", "CALSCALE:GREGORIAN"];
  for (const { time, weekday } of slots) {
    const offset = weekday ? (weekday - today + 7) % 7 : 0;
    let first = Date.parse(day + "T" + time + ":00+08:00") + offset * 86400000;
    if (first <= now.valueOf()) first += (weekday ? 7 : 1) * 86400000;
    lines.push("BEGIN:VEVENT", `UID:care-${weekday ?? 0}-${time.replace(":", "")}@pet.local`,
      "DTSTAMP:" + stamp(now.valueOf()), "DTSTART:" + stamp(first), "DURATION:PT5M",
      "RRULE:FREQ=" + (weekday ? "WEEKLY" : "DAILY"), "TRANSP:TRANSPARENT", "CLASS:PRIVATE",
      "SUMMARY:PET · 照护时间", "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0S",
      "DESCRIPTION:打开 PET 核对今天的照护清单。", "END:VALARM", "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR", ""].join("\r\n");
}
