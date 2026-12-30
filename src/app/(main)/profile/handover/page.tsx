import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireFamily } from "@/lib/account";
import { dailyTasks } from "@/lib/care/data";
import { endedBefore, grantsWithReceipts, handPageSize } from "@/lib/handover/data";
import { allRows, familyData } from "@/lib/pets/data";
import { Handovers } from "@/components/handover/owner";

export const metadata = { title: "限时托管" };

export default async function ManageHandover({ searchParams }: { searchParams: Promise<{ pet?: string }> }) {
  const { role } = await requireFamily();
  if (role !== "owner") redirect("/profile");
  const ctx = await familyData();
  const { db, home } = ctx;
  const now = new Date();
  const cutoff = now.toISOString();
  const [{ pet }, units, tasks, grants, ended] = await Promise.all([
    searchParams,
    allRows((from, to) => db.from("pet_units").select("id,name,species,unit_type,breed", { count: "exact" })
      .eq("household_id", home).order("created_at", { ascending: false }).order("id").range(from, to)),
    dailyTasks(ctx),
    allRows((from, to) => grantsWithReceipts(ctx, 0)
      .is("revoked_at", null).gt("expires_at", cutoff).order("created_at", { ascending: false })
      .order("id").range(from, to)),
    db.from("handover_grants").select("id", { head: true, count: "exact" })
      .eq("household_id", home).not("pet_unit_id", "is", null).or(endedBefore(cutoff)),
  ]);
  if (ended.error) throw new Error("暂时无法读取托管历史。");
  const initial = units.find((u) => u.id === pet)?.id;
  return (
    <div className="pets hand-owner">
      <header className="pet-form-heading">
        <Link aria-label="返回" href={initial ? `/pets/${initial}` : "/profile"} transitionTypes={["back"]}><ArrowLeft /></Link>
        <h1>限时托管</h1>
      </header>
      <Handovers key={home} home={home} units={units} tasks={tasks} grants={grants} endedCount={ended.count ?? 0}
        initial={initial} now={now.getTime()} pageSize={handPageSize} />
    </div>
  );
}
