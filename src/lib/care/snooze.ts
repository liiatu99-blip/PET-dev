import type { CareTemplate } from "@/lib/pets/model";

// 到期时间用当日北京时间的分钟数。仅本机首页推迟，过午夜或模板变更自动失效。
function minute(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function key(task: CareTemplate) {
  return task.id + ":" + task.revision;
}

export function homeReminders(pending: CareTemplate[], day: string, time: string, raw: string | null) {
  const now = minute(time);
  const active: Record<string, number> = {};
  let stored: unknown;
  try { stored = raw && JSON.parse(raw); } catch { /* 遇到损坏的本地数据仍显示待办 */ }
  const until = stored && typeof stored === "object" && "day" in stored && stored.day === day
    && "until" in stored && stored.until && typeof stored.until === "object" ? stored.until : {};
  const due = pending.filter((task) => {
    if (!task.planned_time || task.planned_time.slice(0, 5) > time) return false;
    const id = key(task);
    const stop = Object.hasOwn(until, id) ? Reflect.get(until, id) : null;
    if (typeof stop !== "number" || !Number.isInteger(stop) || stop <= now || stop > now + 15) return true;
    active[id] = stop;
    return false;
  });
  return {
    due,
    snooze: (task: CareTemplate) => JSON.stringify({ day, until: { ...active, [key(task)]: now + 15 } }),
  };
}
