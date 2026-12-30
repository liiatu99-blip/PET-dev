import { validDay } from "@/lib/pets/growth";
import { field, InputError } from "@/lib/pets/input";
import { isId } from "@/lib/pets/model";
import type { Database } from "@/types/database";

export function parseCare(form: FormData, home: string, pet: string): Database["public"]["Functions"]["save_care"]["Args"] {
  const id = (key: string) => {
    const value = form.get(key);
    if (typeof value !== "string" || !isId(value)) throw new InputError("请重新选择照护任务。");
    return value;
  };
  const action = form.get("action");
  if (!["add", "backfill", "undo", "correct"].includes(String(action))) throw new InputError("操作无效。");
  const date = field(form, "day", 10, "日期", true);
  const at = field(form, "time", 5, "时间");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    (action === "backfill" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at))) {
    throw new InputError("请填写有效的日期和时间。");
  }
  const value = field(form, "value", 500, "照护记录");
  if (form.get("kind") === "number" && action !== "undo" && !/^[+-]?\d{1,9}(\.\d{1,4})?$/.test(value)) {
    throw new InputError("请填写数值，整数最多 9 位，小数最多 4 位。");
  }
  if (form.get("kind") === "text" && action !== "undo" && !value) throw new InputError("请写下观察内容。");
  return {
    p_home: home, p_pet: pet, p_template: id("template"), p_revision: id("revision"), p_day: date,
    p_request: id("request"), p_value: value || null,
    p_occurred: action === "backfill" ? date + "T" + at + ":00+08:00" : null,
    p_original: action === "correct" || action === "undo" ? id("original") : null,
    p_undo: action === "undo",
  };
}

export function claimArgs(form: FormData, home: string, user: string): Database["public"]["Functions"]["change_care_claim"]["Args"] {
  if (form.get("expected_home") !== home || form.get("expected_user") !== user) {
    throw new InputError("账号或家庭已变更，请重新核对。", 409);
  }
  const action = form.get("action");
  const day = form.get("day");
  const template = form.get("template");
  const revision = form.get("revision");
  const previous = form.get("previous");
  if ((action !== "claim" && action !== "release") || typeof day !== "string" || !validDay(day) ||
    typeof template !== "string" || !isId(template) || typeof revision !== "string" || !isId(revision) ||
    (previous !== null && (typeof previous !== "string" || !isId(previous))) || (action === "release" && !previous)) {
    throw new InputError("请重新选择照护任务。");
  }
  return { p_home: home, p_action: action, p_template: template, p_revision: revision, p_day: day, p_previous: previous };
}
