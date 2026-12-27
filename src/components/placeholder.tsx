import type { LucideIcon } from "lucide-react";

export function Placeholder({ title, description, icon: Icon }: {
  title: string;
  description: string;
  icon: LucideIcon;
}) {
  return (
    <>
      <h1 className="section-title">{title}</h1>
      <section className="empty-content text-center">
        <Icon size={56} strokeWidth={1.55} aria-hidden="true" className="mx-auto text-brand" />
        <h2 className="mt-6 text-2xl font-bold">{title}功能准备中</h2>
        <p className="subtext">{description}</p>
      </section>
    </>
  );
}
