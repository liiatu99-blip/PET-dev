import { isBreedSpecies, legacyBreed, profileBreed, type BreedSpecies } from "./breeds";
import type { Json, TableRow } from "@/types/database";

export type Pet = TableRow<"pet_units">;
export type UnitType = Pet["unit_type"];
export type PetSummary = Pick<Pet, "id" | "unit_type" | "name" | "species" | "breed" | "avatar_url" | "current_habitat_id">;
export type Habitat = Pick<Pet, "id" | "name">;
export type CareTemplate = TableRow<"care_templates">;
export type RecordType = NonNullable<CareTemplate["field_type"]>;
export type TemplateFields = Pick<CareTemplate, "title" | "unit_label" | "weekday" | "planned_time"> & {
  tracks_weight?: boolean;
  field_type: RecordType;
  schedule_cron: keyof typeof schedules;
};

export const unitTypes = { individual: "个体", group: "群体", habitat: "环境" } as const;
export const fieldTypes = { boolean: "打卡完成", number: "数值记录", text: "文本观察" } as const;
export const weekdays = ["一", "二", "三", "四", "五", "六", "日"] as const;
export const schedules = { daily: "每日", weekly: "每周", custom: "按需" } as const;
export const maxAvatarBytes = 6 * 1024 * 1024;
export const avatarTypes = ["image/jpeg", "image/png", "image/webp"];

export function isId(value: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function memberCounts(units: Pick<PetSummary, "unit_type" | "current_habitat_id">[]) {
  const counts = new Map<string, number>();
  for (const unit of units) {
    const id = unit.current_habitat_id;
    if (id && unit.unit_type !== "habitat") counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function speciesGroup(species: string): BreedSpecies {
  if (isBreedSpecies(species)) return species;
  const known = legacyBreed(species);
  if (known) return known.species;
  if (/兔/.test(species)) return "兔子";
  if (/仓鼠|豚鼠|松鼠|龙猫|刺猬|蜜袋鼯|雪貂|沙鼠|小宠/.test(species)) return "小宠";
  if (/两栖|蛙|蝌蚪|螈|蟾/.test(species)) return "两栖";
  if (/虫|甲虫|螳螂|甲壳虫|蚂蚁|蜘蛛|跳蛛|蝎|蚕/.test(species)) return "虫宠";
  if (/爬宠|龟|蜥蜴|守宫|蛇|壁虎/.test(species)) return "爬宠";
  if (/水族|鱼|虾|水草|珊瑚|螺|蟹|水母/.test(species)) return "水族";
  if (/鸟|鹦鹉|雀|鸽|鸡|鸭|鹌鹑/.test(species)) return "鸟类";
  if (/犬|狗/.test(species)) return "犬";
  if (/猫/.test(species)) return "猫";
  return "其他";
}

// 两张旧九宫格保留原编号。新图按物种分文件，编号仅供查找本地资源。
export const speciesArt = {
  犬: "dog", 猫: "cat", 兔子: "rabbit", 小宠: "small", 鸟类: "bird",
  水族: "fish", 爬宠: "reptile", 两栖: "frog", 虫宠: "insect", 其他: "other",
} satisfies Record<BreedSpecies, string>;

const portraits = {
  individual: { 犬: 0, 猫: 1, 水族: 2, 鸟类: 3, 爬宠: 4, 兔子: 5, 小宠: 18, 两栖: 19, 虫宠: 20, 其他: 21 },
  group: { 犬: 9, 猫: 10, 水族: 6, 鸟类: 11, 爬宠: 12, 小宠: 13, 兔子: 22, 两栖: 23, 虫宠: 24, 其他: 25 },
  habitat: { 犬: 14, 猫: 15, 水族: 7, 鸟类: 8, 爬宠: 16, 小宠: 17, 兔子: 26, 两栖: 27, 虫宠: 28, 其他: 29 },
} satisfies Record<UnitType, Record<BreedSpecies, number>>;

export function avatarIndex(type: UnitType, species: string) {
  return portraits[type][speciesGroup(species)];
}

const extraPortraits: Record<UnitType, Partial<Record<BreedSpecies, string>>> = {
  individual: speciesArt,
  group: { 兔子: "rabbits", 两栖: "frogs", 虫宠: "insects", 其他: "sheep" },
  habitat: { 兔子: "hutch", 两栖: "pond", 虫宠: "box", 其他: "barn" },
};

export function defaultPortrait(type: UnitType, species: string) {
  return extraPortraits[type][speciesGroup(species)];
}

function common(title: string, unit: string | null = null, weekly = false): TemplateFields {
  return { title, field_type: unit ? "number" : "boolean", unit_label: unit, schedule_cron: weekly ? "weekly" : "daily",
    weekday: weekly ? 6 : null, planned_time: null };
}

function observation(title: string): TemplateFields {
  return { title, field_type: "text", unit_label: null, schedule_cron: "custom", weekday: null, planned_time: null };
}

type Suggestion = TemplateFields & { meal?: "喂粮" | "喂食" };

function feed(name: "喂粮" | "喂食", prefix = ""): Suggestion {
  return { ...common(prefix + name, name === "喂粮" ? "克" : null), meal: name };
}

export function recommendations(species: string, breed: string | null = null, type: UnitType = "individual"): TemplateFields[] {
  return suggestedCare(species, breed, type).map((suggestion) => {
    const task = { ...suggestion };
    delete task.meal;
    return task;
  });
}

// 只有推荐表里显式标注的喂食任务能在首次建档时拆分，不根据用户自填的任务名判断。
export function suggestedCare(species: string, breed: string | null, type: UnitType): Suggestion[] {
  const group = speciesGroup(species);
  const match = profileBreed(species, breed);
  const section = match?.section;
  if (type === "habitat" && group !== "水族") {
    const clean = common("清洁环境", null, true);
    if (group === "鸟类") return [common("更换饮水"), common("清理笼底"), clean];
    if (group === "小宠" || group === "兔子") return [common("检查饮水"), common("整理垫料"), clean];
    return [common("温度检查", "°C"), common("湿度检查", "%"), clean];
  }
  switch (group) {
    case "犬": return [feed("喂粮", "早上"), feed("喂粮", "晚上"), common("外出遛弯", "分钟")];
    case "猫": return [feed("喂粮"), common("铲屎")];
    case "兔子": return [common("补充牧草"), common("更换饮水"), observation("食欲与便便观察")];
    case "小宠": return [common("检查饮水"), { ...common("体重", "克", true), tracks_weight: type === "individual" }, observation("活动观察")];
    case "两栖":
      if (match && ["am1", "am11", "am12", "am15", "am16"].includes(match.id)) {
        return [common("水温", "°C"), observation("水质观察"), observation("状态观察")];
      }
      return [common("温度检查", "°C"), common("湿度检查", "%"), observation("状态观察")];
    case "虫宠": return [common("湿度检查", "%"), observation("进食观察"), observation("生长记录")];
    case "水族": {
      if (match?.id === "aw11") return [common("温度检查", "°C"), common("湿度检查", "%"), observation("活动观察")];
      const water = common("周六换水", "升", true);
      if (section === "虾蟹" || section === "螺贝") return [common("水温", "°C"), observation("活动观察"), water];
      if (section === "海水鱼" || section === "其他水族") return [common("水温", "°C"), observation("水质观察"), water];
      return [water, feed("喂食")];
    }
    case "鸟类": {
      const list = [common("温度检查", "°C"), common("湿度检查", "%"), feed("喂食")];
      if (match) list.push(common("更换饮水"));
      return list;
    }
    case "爬宠":
      if (section === "蛇" || section === "守宫") return [common("温度检查", "°C"), common("湿度检查", "%"), observation("蜕皮记录")];
      return [common("温度检查", "°C"), common("湿度检查", "%"), feed("喂食")];
    default: return [feed("喂食"), common("清洁环境", null, true)];
  }
}

export function describeTemplate(t: Pick<CareTemplate, "field_type" | "unit_label" | "schedule_cron" | "weekday" | "planned_time">) {
  const cycle = t.schedule_cron ?? "daily";
  const label = Object.hasOwn(schedules, cycle) ? schedules[cycle as keyof typeof schedules] : "自定义";
  const day = cycle === "weekly" ? (t.weekday ? weekdays[t.weekday - 1] : "（待选星期）") : "";
  return [fieldTypes[t.field_type ?? "boolean"], t.unit_label, label + day, t.planned_time?.slice(0, 5)]
    .filter(Boolean).join(" · ");
}

function readText(value: unknown) {
  return typeof value === "string" ? value : "";
}

function readTags(value: unknown) {
  return Array.isArray(value) ? value.map(readText).filter(Boolean).join("、") : readText(value);
}

export function readBio(value: Json) {
  const bio = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    personality: readTags(bio.personality),
    size: readText(bio.size),
    play_styles: readTags(bio.play_styles),
    intro: readText(bio.intro),
  };
}

export function readMedicalNotes(notes: string | null) {
  if (notes) {
    try {
      const info = JSON.parse(notes);
      if (info?.version === 1) {
        return { allergies: readText(info.allergies), medical: readText(info.medical), feeding: readText(info.feeding) };
      }
    } catch {
      // 首阶段的字段也允许普通文本，原样放入病历备注。
    }
  }
  return { allergies: "", medical: notes ?? "", feeding: "" };
}
