import "server-only";
import { createHash } from "node:crypto";
import { allRows, type familyData } from "@/lib/pets/data";
import type { Supply, SupplyMember, SupplySummary } from "./model";

type Context = Awaited<ReturnType<typeof familyData>>;

// 首页只取到期项的认领状态，单独读取失败也不应妨碍喂食等照护。
export async function supplySummary({ db, home }: Context, day: string): Promise<SupplySummary | null> {
  try {
    const rows = await allRows((from, to) => db.from("household_supplies").select("claimed_by", { count: "exact" })
      .eq("household_id", home).lte("need_on", day).order("id").range(from, to));
    const claimed = rows.filter((item) => item.claimed_by !== null).length;
    return { claimed, waiting: rows.length - claimed };
  } catch {
    return null;
  }
}

function members({ db, home }: Context) {
  return allRows((from, to) => db.from("household_members").select("user_id, display_name, role", { count: "exact" })
    .eq("household_id", home).order("user_id").range(from, to));
}

function stamp(ctx: Context, day: string, items: Pick<Supply, "id" | "revision">[], people: SupplyMember[]) {
  const body = [ctx.home, ctx.userId, day, items.map((item) => [item.id, item.revision]),
    people.map((person) => [person.user_id, person.display_name, person.role])];
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

export async function supplyList(ctx: Context, day: string) {
  const [items, people] = await Promise.all([
    allRows((from, to) => ctx.db.from("household_supplies")
      .select("id, name, spec, need_on, claimed_by, bought_by, bought_on, price_fen, remind_days, revision", { count: "exact" })
      .eq("household_id", ctx.home).order("created_at", { ascending: false }).order("id").range(from, to)),
    members(ctx),
  ]);
  return { items, people, stamp: stamp(ctx, day, items, people) };
}

export async function checkSupplies(ctx: Context, day: string) {
  const [items, people] = await Promise.all([
    allRows((from, to) => ctx.db.from("household_supplies").select("id, revision", { count: "exact" })
      .eq("household_id", ctx.home).order("created_at", { ascending: false }).order("id").range(from, to)),
    members(ctx),
  ]);
  return stamp(ctx, day, items, people);
}
