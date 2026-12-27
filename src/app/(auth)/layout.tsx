import { redirect } from "next/navigation";
import { readAccount } from "@/lib/account";
import { Scene } from "@/components/brand";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const account = await readAccount();
  if (account) redirect(account.membership ? "/" : "/onboarding");

  return (
    <main className="page-inset entry-screen">
      <header className="entry-cover">
        <div className="login-art"><Scene name="login" /></div>
      </header>
      {children}
    </main>
  );
}
