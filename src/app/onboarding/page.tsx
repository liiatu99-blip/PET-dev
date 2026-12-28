import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand, Scene } from "@/components/brand";
import { FamilyForm } from "@/components/family-form";
import { SignOut } from "@/components/sign-out";
import { readAccount } from "@/lib/account";

export const metadata = { title: "创建或加入家庭" };

export default async function Onboarding() {
  const account = await readAccount();
  if (!account) redirect("/login");
  if (account.membership) redirect("/");
  return (
    <main className="page-inset entry-screen">
      <header className="entry-cover entry-cover--family">
        <div className="cover-top">
          <Brand />
          <SignOut />
        </div>
        <Scene name="family" />
      </header>
      <section className="form-section">
        <FamilyForm />
        <Link className="forgot-link" href="/account">账号与数据</Link>
      </section>
    </main>
  );
}
