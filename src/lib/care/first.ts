import { field, InputError } from "@/lib/pets/input";
import { recommendations, speciesArt, unitTypes, type UnitType } from "@/lib/pets/model";

// 只给出可修改的时间示例。按需观察没有固定时刻。
export function firstPlan(species: string, kind: UnitType) {
  return recommendations(species, null, kind).map((task, i) => ({
    ...task,
    planned_time: task.schedule_cron === "custom" ? null
      : task.schedule_cron === "weekly" ? "10:00" : ["08:00", "18:00", "19:00", "20:00"][i] ?? null,
  }));
}

export function parseFirst(form: FormData) {
  const kind = field(form, "unit_type", 12, "类型", true);
  if (!Object.hasOwn(unitTypes, kind)) throw new InputError("请选择档案类型。");
  const category = field(form, "category", 12, "类别", true);
  if (!Object.hasOwn(speciesArt, category)) throw new InputError("请选择一个类别。");
  const species = category === "其他" ? field(form, "species", 40, "物种") || "其他" : category;
  const name = field(form, "name", 50, "名字", true);
  if (/\p{Cc}/u.test(name + species)) throw new InputError("名字或物种里不能换行。");
  // 浏览器只能挑选序号和时间。任务名、字段、单位和周期都由服务器决定。
  const plan = firstPlan(species, kind as UnitType);
  const selected = form.getAll("task");
  if (new Set(selected).size !== selected.length) throw new InputError("请不要重复选择同一个任务。");
  const tasks = selected.map((key) => {
    if (typeof key !== "string" || !/^\d$/.test(key) || !plan[+key]) throw new InputError("请重新选择照护安排。");
    const task = plan[+key];
    const time = field(form, "time-" + key, 5, "计划时间");
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new InputError("请填写有效的计划时间。");
    return { ...task, planned_time: task.schedule_cron === "custom" ? null : time || null };
  });
  return { p_kind: kind, p_name: name, p_species: species, p_tasks: tasks };
}
