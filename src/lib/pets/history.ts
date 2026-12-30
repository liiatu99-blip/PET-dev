import { weightIn } from "./growth";
import type { Database, TableRow } from "@/types/database";
import type { CareTemplate, Habitat } from "./model";

export type Transfer = Pick<TableRow<"unit_transfers">,
  "id" | "from_habitat_id" | "to_habitat_id" | "note" | "transferred_at">;
export type CareLog = Pick<TableRow<"care_logs">,
  "id" | "template_id" | "task_date" | "value_text" | "value_number" | "habitat_snapshot_id" | "created_at" | "executor_name"
  | "pet_unit_id" | "executor_user_id" | "template_title" | "unit_label" | "habitat_name" | "record_type"
  | "voided_at" | "superseded_by" | "logged_at" | "on_demand" | "measurement" | "handover_grant_id">;
export type HistoryKeys = Database["public"]["Functions"]["pet_history_page"]["Returns"];
export type TrendRange = "30" | "90" | "all";
type Reading = Pick<CareLog, "id" | "template_id" | "task_date" | "created_at" | "logged_at" | "measurement"
  | "unit_label" | "value_number" | "on_demand" | "record_type" | "template_title">
  & { voided_at?: string | null; series_count?: number };
export type Trend = { id: string; title: string; unit: string; total?: number; points: { date: string; value: number }[] };

export function habitatNames(habitats: Habitat[]) {
  return new Map(habitats.map(({ id, name }) => [id, name]));
}

export function moveTitle(move: Transfer, names: Map<string, string>) {
  const label = (id: string | null) => id ? names.get(id) ?? "未知环境" : "未绑定";
  return `${label(move.from_habitat_id)} → ${label(move.to_habitat_id)}`;
}

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function displayTime(instant: string | null) {
  if (!instant) return "时间未记录";
  if (instant.length === 10) return instant;
  return dateFormatter.format(new Date(instant)).replaceAll("/", "-");
}

export function timeline(logs: CareLog[], moves: Transfer[], templates: CareTemplate[], habitats: Habitat[], keys?: HistoryKeys) {
  const names = habitatNames(habitats);
  const byId = new Map(templates.map((t) => [t.id, t]));
  const corrections = new Set(logs.map((log) => log.superseded_by));
  for (const key of keys ?? []) if (key.corrected) corrections.add(key.entry_id);
  const events = logs.map((log) => {
    const template = log.template_id ? byId.get(log.template_id) : null;
    const unit = log.record_type ? log.unit_label : template?.unit_label;
    const value = log.value_number !== null
      ? [log.value_number, unit].filter((part) => part != null).join(" ")
      : log.value_text || "已完成";
    // 未保留快照时绝不能拿当前环境填补历史。
    const snapshot = log.habitat_snapshot_id ? log.habitat_name ?? names.get(log.habitat_snapshot_id) ?? "未知环境" : "未记录";
    return {
      id: log.id, at: log.created_at ?? log.task_date, title: `${log.template_title ?? template?.title ?? "照护记录"} ${value}`,
      inserted: log.logged_at, log, snapshot, note: (log.handover_grant_id ? "托管 · " : "") + log.executor_name,
      change: log.voided_at ? (log.superseded_by ? "原记录已更正" : log.handover_grant_id ? "户主已撤销" : "已撤销")
        : corrections.has(log.id) ? "更正后" : log.logged_at && log.logged_at !== log.created_at ? "补记" : "",
      kind: "log" as const,
    };
  });
  const transfers = moves.map((move) => ({
    id: move.id, at: move.transferred_at, title: moveTitle(move, names), note: move.note,
    inserted: move.transferred_at, snapshot: null, kind: "move" as const,
  }));
  if (keys) {
    // 按数据库游标顺序还原。浏览器的毫秒时间戳无法区分同一毫秒内的两次操作。
    const byKey = new Map([...events, ...transfers].map((item) => [item.kind + item.id, item]));
    return keys.map((key) => byKey.get(key.kind + key.entry_id)).filter((item) => item !== undefined);
  }
  const timestamp = (date: string | null) => date ? Date.parse(date) : -Infinity;
  return [...events, ...transfers].sort((a, b) => timestamp(b.at) - timestamp(a.at) ||
    timestamp(b.inserted) - timestamp(a.inserted) || b.id.localeCompare(a.id));
}

export function trends(logs: Reading[], templates: CareTemplate[], previousWeightUnit?: string): Trend[] {
  const series = new Map<string, Trend>();
  // 与 pet_trend_points 一致。Date.parse 只保留毫秒，时刻相同时再比较小数秒。
  const at = (log: Reading) => log.created_at ?? log.task_date + "T00:00:00+08:00";
  const fraction = (s: string) => (s.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0");
  const order = (a: string | null, b: string | null) => {
    if (a === b) return 0;
    if (!a || !b) return a ? 1 : -1;
    return Date.parse(a) - Date.parse(b) || fraction(a).localeCompare(fraction(b));
  };
  const ascending = logs.filter((l) => !l.voided_at).sort((a, b) =>
    order(at(a), at(b)) || order(a.logged_at, b.logged_at) || b.id.localeCompare(a.id));
  const latest = ascending.findLast((log) => log.measurement === "weight");
  const weightUnit = latest?.unit_label === "克" || latest?.unit_label === "g" ? "克" : "千克";
  if (latest || previousWeightUnit) series.set("weight", {
    id: "weight", title: "体重", unit: latest ? weightUnit : previousWeightUnit!, total: latest?.series_count, points: [],
  });
  for (const t of templates) {
    if (t.field_type === "number" && !t.tracks_weight) {
      series.set(t.id, { id: t.id, title: t.title, unit: t.unit_label || "", points: [] });
    }
  }
  for (const log of ascending) {
    if (log.value_number === null || !Number.isFinite(log.value_number)) continue;
    if (log.measurement === "weight") {
      series.get("weight")?.points.push({
        date: log.created_at ? displayTime(log.created_at) : log.task_date,
        value: weightIn(log.value_number, log.unit_label, weightUnit),
      });
      continue;
    }
    if (!log.template_id) continue;
    // 模板改单位或类型后，旧数据按当时单位独立成线，避免把克和千克画在一起。
    let current = series.get(log.template_id);
    const date = log.created_at ? displayTime(log.created_at) : log.task_date;
    const unit = log.unit_label || "";
    if (log.record_type === "number" && (!current || unit !== current.unit)) {
      const key = log.template_id + ":" + unit;
      if (!series.has(key)) series.set(key, { id: key, title: log.template_title ?? "照护记录", unit, points: [] });
      current = series.get(key);
    }
    if (current && log.series_count) current.total = log.series_count;
    current?.points.push({ date, value: log.value_number });
  }
  return [...series.values()];
}
