import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { familyData } from "@/lib/pets/data";
import { shanghaiTime } from "@/lib/care/plan";
import { supplyList } from "@/lib/supplies/data";
import { Supplies } from "@/components/supplies/list";
import "./supplies.css";

export const metadata = { title: "全家补货单" };

export default async function SupplyPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const ctx = await familyData();
  const { day, time } = shanghaiTime(new Date());
  const [list, { from }] = await Promise.all([supplyList(ctx, day), searchParams]);
  return (
    <div className="pets supply-page">
      <header className="pet-form-heading">
        <Link aria-label="返回" href={from === "profile" ? "/profile" : "/"} transitionTypes={["back"]}><ArrowLeft /></Link>
        <h1>全家补货单</h1>
      </header>
      <Supplies key={ctx.home + ctx.userId} home={ctx.home} user={ctx.userId} day={day} time={time} {...list} />
    </div>
  );
}
