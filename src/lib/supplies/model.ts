import type { Database, TableRow } from "@/types/database";
import { isId } from "@/lib/pets/model";

export type Supply = Omit<TableRow<"household_supplies">, "household_id" | "created_at">;
export type SupplyMember = Pick<TableRow<"household_members">, "user_id" | "display_name" | "role">;
type Args = Database["public"]["Functions"]["change_supply"]["Args"];
export type SupplyAction = Args["p_action"];
export type SupplySummary = { waiting: number; claimed: number };

export function due(item: Pick<Supply, "need_on">, today: string) {
  return item.need_on !== null && item.need_on <= today;
}

// 两个参数均为北京时间的 YYYY-MM-DD。只做日历加减，不取设备本地时区。
export function reminderDays(item: Pick<Supply, "need_on">, today: string) {
  if (!item.need_on) return null;
  if (due(item, today)) return 7;
  return (Date.parse(item.need_on) - Date.parse(today)) / 86400000;
}

export function reminderDate(today: string, days: number) {
  const result = new Date(Date.parse(today) + days * 86400000);
  return result.toISOString().slice(0, 10);
}

export function dateLabel(value: string, today: string) {
  if (value === today) return "今天";
  const [year, month, day] = value.split("-");
  return (year === today.slice(0, 4) ? "" : year + "年") + Number(month) + "月" + Number(day) + "日";
}

export function priceText(fen: number) {
  return (fen / 100).toFixed(2).replace(/\.00$/, "");
}

export function inquiry(item: Pick<Supply, "name" | "spec">) {
  // 只有这两项来自家庭输入。不要拼接价格、购买记录、账号或档案。
  return "你好，请问店里有「" + item.name + "」" + (item.spec ? "（" + item.spec + "）" : "") +
    "的现货吗？到店自取多少钱，什么时候可以取？";
}

const actions = ["add", "stock", "claim", "release", "buy", "request", "remind", "edit", "remove"] as const;

export function supplyArgs(form: FormData, home: string, user: string): { args: Args } | { error: string } {
  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  if (read("home") !== home || read("user") !== user) return { error: "账号或家庭已变更，请刷新后核对。" };
  const action = actions.find((a) => a === read("action"));
  if (!action) return { error: "请选择要做的事。" };
  const args: Args = { p_home: home, p_action: action };
  if (action !== "add" && action !== "stock") {
    args.p_id = read("id");
    args.p_revision = read("revision");
    if (!isId(args.p_id) || !isId(args.p_revision)) return { error: "请重新打开这件用品。" };
  }
  if (action === "add" || action === "stock" || action === "edit") {
    const name = read("name");
    const spec = read("spec");
    if (!name || [...name].length > 40 || [...spec].length > 60 || /[\p{Cc}\u2028\u2029]/u.test(name + spec)) {
      return { error: "请填 1 至 40 个字的用品名，规格最多 60 个字。" };
    }
    args.p_name = name;
    args.p_spec = spec;
  }
  const price = read("price").normalize("NFKC");
  if ((action === "stock" || action === "buy" || action === "edit") && price) {
    if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(price)) return { error: "请填 0 至 99999.99 元，最多两位小数。" };
    const [yuan, fraction = ""] = price.split(".");
    args.p_price_fen = Number(yuan) * 100 + Number(fraction.padEnd(2, "0"));
  }
  const days = read("days").normalize("NFKC");
  if ((action === "stock" || action === "buy" || action === "remind") && days) {
    if (!/^[1-9]\d{0,2}$/.test(days) || Number(days) > 365) return { error: "提醒时间请填 1 至 365 的整数。" };
    args.p_days = Number(days);
  }
  return { args };
}
