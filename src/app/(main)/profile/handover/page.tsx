import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireFamily } from "@/lib/account";
import { dailyTasks } from "@/lib/care/data";
import { allRows, familyData } from "@/lib/pets/data";
import { Handovers } from "@/components/handover/owner";

export const metadata = { title: "限时托管" };

export default async function ManageHandover({ searchParams }: { searchParams: Promise<{ pet?: string }> }) {
  const { role } = await requireFamily();
  if (role !== "owner") redirect("/profile");
  const ctx = await familyData();
  const { db, home } = ctx;
  const [{ pet }, units, tasks, grants, logs] = await Promise.all([
    searchParams,
    allRows((from, to) => db.from("pet_units").select("id,name,species,unit_type,breed", { count: "exact" })
      .eq("household_id", home).order("created_at", { ascending: false }).order("id").range(from, to)),
    dailyTasks(ctx),
    allRows((from, to) => db.from("handover_grants")
      .select("id,caregiver_name,expires_at,created_at,revoked_at,claimed_at,pet_unit_id,pet_name,instructions,allowed_template_ids,template_titles,template_revisions,species,unit_type", { count: "exact" })
      .eq("household_id", home).not("pet_unit_id", "is", null).order("created_at", { ascending: false })
      .order("id").range(from, to)),
    allRows((from, to) => db.from("care_logs")
      .select("id,handover_grant_id,template_title,value_text,value_number,unit_label,created_at,voided_at", { count: "exact" })
      .eq("household_id", home).not("handover_grant_id", "is", null).order("created_at", { ascending: false })
      .order("id").range(from, to)),
  ]);
  const initial = units.find((u) => u.id === pet)?.id;
  return (
    <div className="pets hand-owner">
      <header className="pet-form-heading">
        <Link aria-label="返回" href={initial ? `/pets/${initial}` : "/profile"} transitionTypes={["back"]}><ArrowLeft /></Link>
        <h1>限时托管</h1>
      </header>
      <Handovers home={home} units={units} tasks={tasks} grants={grants} logs={logs}
        initial={initial} now={new Date().getTime()} />
    </div>
  );
}
