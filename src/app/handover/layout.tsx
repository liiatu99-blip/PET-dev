import "../(main)/pets/pets.css";
import "../(main)/care.css";
import "../handover.css";

export const metadata = {
  title: "限时托管",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer" as const,
};

export default function HandoverLayout({ children }: { children: React.ReactNode }) {
  return <main className="pets page-inset hand-session">{children}</main>;
}
