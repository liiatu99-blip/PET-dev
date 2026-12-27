import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { readAccount } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import { AccountPanel } from "@/components/account/panel";
import { BottomNav } from "@/components/bottom-nav";
import { PageContent } from "@/components/motion/routes";
import "../(main)/pets/pets.css";
import "./account.css";

export const metadata = { title: "账号与数据" };

export default async function Account() {
  const [account, db] = await Promise.all([readAccount(), createClient()]);
  if (!account || !db) redirect("/login");
  const home = account.membership?.households;
  const owner = account.membership?.role === "owner";
  const others = home && owner ? await db.from("household_members").select("user_id, display_name")
    .eq("household_id", home.id).neq("user_id", account.userId).order("joined_at") : null;
  if (others?.error) throw new Error("暂时无法核对家庭成员。");
  return (
    <div className="family-shell">
      <PageContent>
        <div className="pets account-panel">
          <header className="pet-form-heading">
            <Link href={home ? "/profile" : "/onboarding"} aria-label="返回" transitionTypes={["back"]}><ArrowLeft /></Link>
            <h1>账号与数据</h1>
          </header>
          <AccountPanel userId={account.userId} email={account.email} home={home} owner={owner} others={others?.data ?? []} />
        </div>
      </PageContent>
      {home && <BottomNav />}
    </div>
  );
}
