import "./pets/pets.css";
import "./care.css";
import "../handover.css";
import { PageContent } from "@/components/motion/routes";
import { requireFamily } from "@/lib/account";
import { BottomNav } from "@/components/bottom-nav";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  await requireFamily();
  return (
    <div className="family-shell">
      <PageContent>{children}</PageContent>
      <BottomNav />
    </div>
  );
}
