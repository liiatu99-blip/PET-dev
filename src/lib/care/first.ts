import { field, InputError } from "@/lib/pets/input";
import { suggestedCare, speciesArt, unitTypes, type TemplateFields, type UnitType } from "@/lib/pets/model";

export const mealOptions = ["每天一次", "早晚两次", "早中晚三次"] as const;
const mealSlots = [
  [{ prefix: "", time: "08:00" }],
  [{ prefix: "早上", time: "08:00" }, { prefix: "晚上", time: "18:00" }],
  [{ prefix: "早上", time: "08:00" }, { prefix: "中午", time: "12:00" }, { prefix: "晚上", time: "18:00" }],
];

// 这里只给可调的时间示例，普通任务的默认时间不随分餐新增或减少而改变。
export function firstPlan(species: string, kind: UnitType, count?: number) {
  const base = suggestedCare(species, null, kind);
  const defaults = kind === "habitat" ? 0 : base.filter((task) => task.meal).length;
  const meals = count ?? defaults;
  if (count !== undefined && (!defaults || !mealSlots[count - 1])) throw new InputError("请重新选择喂食次数。");
  const tasks: TemplateFields[] = [];
  const slots = new Set<number>();
  for (const [i, { meal, ...task }] of base.entries()) {
    const planned_time = task.schedule_cron === "custom" ? null
      : task.schedule_cron === "weekly" ? "10:00" : ["08:00", "18:00", "19:00", "20:00"][i] ?? null;
    if (!meal || !meals) {
      tasks.push({ ...task, planned_time });
    } else if (!slots.size) {
      for (const slot of mealSlots[meals - 1]) {
        slots.add(tasks.length);
        tasks.push({ ...task, title: slot.prefix + meal,
          planned_time: meals === 1 && defaults === 1 ? planned_time : slot.time });
      }
    }
  }
  return { tasks, meals, slots };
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
  const count = field(form, "meals", 1, "喂食次数");
  if (form.getAll("meals").length > 1 || (count && !/^[1-3]$/.test(count))) throw new InputError("请重新选择喂食次数。");
  const { tasks: plan, meals, slots } = firstPlan(species, kind as UnitType, count ? Number(count) : undefined);
  const mealTimes = new Set<string>();
  const selected = form.getAll("task");
  if (new Set(selected).size !== selected.length) throw new InputError("请不要重复选择同一个任务。");
  const tasks = selected.map((key) => {
    if (typeof key !== "string" || !/^\d$/.test(key) || !plan[+key]) throw new InputError("请重新选择照护安排。");
    const task = plan[+key];
    const time = field(form, "time-" + key, 5, "计划时间");
    if (meals > 1 && slots.has(+key)) {
      if (!time || mealTimes.has(time)) throw new InputError("请为勾选的每一餐设置不同的时间。");
      mealTimes.add(time);
    }
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new InputError("请填写有效的计划时间。");
    return { ...task, planned_time: task.schedule_cron === "custom" ? null : time || null };
  });
  return { p_kind: kind, p_name: name, p_species: species, p_tasks: tasks };
}
