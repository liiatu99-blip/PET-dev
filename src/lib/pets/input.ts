import { shanghaiTime } from "@/lib/care/plan";
import { shiftMonths, validDay } from "./growth";
import { breedError, findBreed, isBreedSpecies } from "./breeds";
import { fieldTypes, isId, schedules, unitTypes, type TemplateFields } from "./model";

export class InputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function field(form: FormData, name: string, limit: number, label: string, required = false) {
  const raw = form.get(name);
  if (raw !== null && typeof raw !== "string") throw new InputError(`请检查${label}。`);
  const text = (raw ?? "").trim();
  if (!text && required) throw new InputError(`请填写${label}。`);
  if (text.includes("\0") || Array.from(text).length > limit) {
    throw new InputError(`${label}请控制在 ${limit} 个字符以内。`);
  }
  return text;
}

function option<T extends object>(form: FormData, name: string, choices: T, label: string) {
  const value = form.get(name);
  if (typeof value !== "string" || !Object.hasOwn(choices, value)) throw new InputError(`请选择${label}。`);
  return value as keyof T & string;
}

export function habitatId(form: FormData, name: string) {
  const value = form.get(name);
  if (value === "") return null;
  if (typeof value !== "string" || !isId(value)) throw new InputError("请选择有效的环境。");
  return value;
}

function tags(value: string) {
  return [...new Set(value.split(/[、,，\n]/).map((tag) => tag.trim()).filter(Boolean))];
}

// 公开字段采用白名单，从不合并表单原始对象或私密备注。
export function parseProfile(form: FormData) {
  const unit_type = option(form, "unit_type", unitTypes, "类型");
  const name = field(form, "name", 50, "名称", true);
  const species = field(form, "species", 40, "物种", true);
  if (/\p{Cc}/u.test(species)) throw new InputError("请填写单行物种名称。");
  const rawBreed = field(form, "breed", 40, "品种");
  let breed: string | null = null;
  if (rawBreed) {
    if (unit_type === "habitat") throw new InputError("环境档案不能填写品种。");
    const issue = breedError(species, rawBreed);
    if (issue) throw new InputError(issue);
    breed = isBreedSpecies(species) ? findBreed(species, rawBreed)?.name ?? rawBreed : rawBreed;
  }
  const current_habitat_id = unit_type === "habitat" ? null : habitatId(form, "current_habitat_id");
  const public_bio = {
    personality: tags(field(form, "personality", 120, "性格标签")),
    size: field(form, "size", 40, "体型或大小"),
    play_styles: tags(field(form, "play_styles", 120, "偏好玩法")),
    intro: field(form, "intro", 400, "简介"),
  };
  const allergies = field(form, "allergies", 500, "过敏史");
  const medical = field(form, "medical", 1000, "疫苗或病历备注");
  const feeding = field(form, "feeding", 500, "喂养注意事项");
  const private_medical_notes = allergies || medical || feeding
    ? JSON.stringify({ version: 1, allergies, medical, feeding }) : null;
  return { unit_type, name, species, breed, current_habitat_id, public_bio, private_medical_notes,
    ...parseBasics(form, unit_type) };
}

export function parseTemplate(form: FormData): TemplateFields {
  const field_type = option(form, "field_type", fieldTypes, "记录类型");
  const schedule_cron = option(form, "schedule_cron", schedules, "周期");
  const day = field(form, "weekday", 1, "星期");
  if (schedule_cron === "weekly" && !/^[1-7]$/.test(day)) throw new InputError("请选择每周的哪一天。");
  const time = field(form, "planned_time", 5, "计划时间");
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new InputError("请填写有效的计划时间。");
  const unit = field_type === "number" ? field(form, "unit_label", 16, "单位") || null : null;
  const tracksWeight = form.get("tracks_weight");
  if (tracksWeight === "true" && (!unit || !["克", "千克", "公斤", "kg", "g"].includes(unit))) {
    throw new InputError("记录体重请使用克或千克。");
  }
  return {
    ...(tracksWeight !== null && { tracks_weight: tracksWeight === "true" }),
    title: field(form, "title", 60, "任务名称", true),
    field_type,
    unit_label: unit,
    schedule_cron,
    weekday: schedule_cron === "weekly" ? Number(day) : null,
    planned_time: schedule_cron === "custom" ? null : time || null,
  };
}

export function beijingInstant(value: string) {
  if (!validDay(value.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new InputError("请选择正确的日期和时间。");
  }
  return value + ":00+08:00";
}

function parseBasics(form: FormData, type: keyof typeof unitTypes) {
  // 旧版编辑表单没有这一组字段，不把已有资料意外清空。
  if (!form.has("arrived_on") && !form.has("birth_date") && !form.has("age_mode") &&
    !form.has("group_size") && !form.has("sex") && !form.has("neutered")) return {};
  const today = shanghaiTime(new Date()).day;
  const readDate = (key: string, label: string) => {
    const day = field(form, key, 10, label);
    if (day && (!validDay(day) || day > today)) throw new InputError(label + "应是今天或之前的有效日期。");
    return day || null;
  };
  const arrived_on = readDate("arrived_on", type === "habitat" ? "启用日期" : "到家日期");
  if (type === "habitat") return { arrived_on };
  if (type === "group") {
    const amount = field(form, "group_size", 8, "群体数量");
    if (amount && !/^[1-9]\d*$/.test(amount)) throw new InputError("群体数量请填写正整数。");
    return { arrived_on, group_size: amount ? Number(amount) : null };
  }

  const raw = field(form, "sex", 8, "性别");
  if (raw && raw !== "male" && raw !== "female") throw new InputError("请选择性别。");
  const sex: "male" | "female" | null = raw === "male" || raw === "female" ? raw : null;
  const status = field(form, "neutered", 5, "绝育情况");
  if (status && status !== "true" && status !== "false") throw new InputError("请选择绝育情况。");
  const estimated_birth = form.get("age_mode") === "estimate";
  let birth_date = readDate("birth_date", "出生日期");
  if (estimated_birth) {
    const years = field(form, "age_years", 3, "岁数");
    const months = field(form, "age_months", 2, "月数");
    if ((!years && !months) || (years && !/^\d+$/.test(years)) ||
       (months && !/^\d+$/.test(months)) || Number(months) > 11) {
      throw new InputError("请填写估计年龄，月数应在 0 至 11 之间。");
    }
    // 编辑其他资料时保留估算基准，避免生日每次保存都向后漂移。
    if (!birth_date) birth_date = shiftMonths(today, -(Number(years) * 12 + Number(months)));
  }
  if (birth_date && arrived_on && !estimated_birth && arrived_on < birth_date) {
    throw new InputError("到家日期不能早于生日。");
  }
  return { arrived_on, birth_date, estimated_birth, sex, neutered: status ? status === "true" : null };
}

export function parseWeight(form: FormData, optional = false) {
  const raw = field(form, "weight", 14, "体重");
  if (!raw && optional) return { p_weight: null, p_weight_unit: null };
  const unit = field(form, "weight_unit", 2, "体重单位");
  if (!/^\d{1,9}(?:\.\d{1,4})?$/.test(raw) || Number(raw) <= 0 || (unit !== "克" && unit !== "千克")) {
    throw new InputError("体重请填大于零的数值，最多 4 位小数，单位选克或千克。");
  }
  return { p_weight: Number(raw), p_weight_unit: unit };
}
