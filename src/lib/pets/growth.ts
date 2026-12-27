import type { Pet } from "./model";

export type Basics = Pick<Pet, "birth_date" | "estimated_birth" | "sex" | "neutered" | "arrived_on" | "group_size">;

export function validDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith("0000") &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

// 月底和闰日按目标月最后一天截断。所有日期均是北京时间的自然日。
export function shiftMonths(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  const target = new Date(date);
  target.setUTCMonth(date.getUTCMonth() + offset + 1, 0);
  target.setUTCDate(Math.min(date.getUTCDate(), target.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

export function ageParts(birth: string, today: string) {
  const [y, m] = birth.split("-").map(Number);
  const [year, month] = today.split("-").map(Number);
  let count = (year - y) * 12 + month - m;
  if (shiftMonths(birth, count) > today) count--;
  return { years: Math.floor(count / 12), months: count % 12 };
}

export function ageLabel(birth: string | null, today: string, estimated = false) {
  if (!birth || birth > today) return "";
  const { years, months } = ageParts(birth, today);
  if (years || months) return (estimated ? "约 " : "") + (years ? years + " 岁" : "") +
    (years && months ? " " : "") + (months ? months + " 个月" : "");
  if (estimated) return "不足 1 个月";
  const days = (Date.parse(today) - Date.parse(birth)) / 86400000;
  return days ? days + " 天" : "今天出生";
}

export function weightIn(value: number, source: string | null, target: "克" | "千克") {
  const grams = source === "克" || source === "g" ? value : value * 1000;
  return Number((target === "克" ? grams : grams / 1000).toFixed(7));
}

type Weight = { value_number: number | null; unit_label: string | null };

export function weightChange(current?: Weight, previous?: Weight) {
  if (current?.value_number == null || previous?.value_number == null) return "";
  const grams = Number((weightIn(current.value_number, current.unit_label, "克") -
    weightIn(previous.value_number, previous.unit_label, "克")).toFixed(4));
  if (!grams) return "与上次持平";
  const unit = Math.abs(grams) < 1000 ? "克" : "千克";
  return `比上次${grams > 0 ? "重" : "轻"} ${weightIn(Math.abs(grams), "克", unit)} ${unit}`;
}
