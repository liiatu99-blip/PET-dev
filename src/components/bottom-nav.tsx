"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/", label: "照护" },
  { href: "/pets", label: "档案" },
  { href: "/walks", label: "约遛" },
  { href: "/profile", label: "我的" },
] as const;

export function activeTab(path: string) {
  if (path === "/supplies") return 0;
  if (path === "/account") return 3;
  return tabs.findIndex(({ href }) => path === href || (href !== "/" && path.startsWith(href + "/")));
}

export function BottomNav() {
  const current = activeTab(usePathname());
  return (
    <nav className="bottom-nav fixed inset-x-0 bottom-0 z-10 mx-auto grid w-full max-w-md grid-cols-4"
      aria-label="主导航">
      {tabs.map(({ href, label }, index) => (
        <Link key={href} href={href} aria-current={index === current ? "page" : undefined}
          transitionTypes={[index > current ? "forward" : "back"]}
          className="flex flex-col items-center justify-center">
          <span aria-hidden="true" className="nav-icon"
            style={{ backgroundPositionX: `${index * 100 / (tabs.length - 1)}%` }} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
