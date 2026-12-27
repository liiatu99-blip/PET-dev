"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, ViewTransition, type ReactNode } from "react";
import { activeTab } from "../bottom-nav";

// 页眉、头像和正文需要独立图层。不支持分组的浏览器直接移动新内容，避免旧画面退场时闪白。
const grouped = typeof document !== "undefined" && "startViewTransition" in document &&
  CSS.supports("view-transition-group: contain");

export function Shared({ name, children }: { name: string; children: ReactNode }) {
  const style = name === "pet-heading" ? "fixed-bar" : "pet-portrait";
  return (
    <ViewTransition name={name} default="none"
      share={grouped ? { default: "none", forward: style, back: style } : "none"}>
      {children}
    </ViewTransition>
  );
}

export function PageContent({ children }: { children: ReactNode }) {
  const path = usePathname();
  const last = useRef(path);
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = path;
    if (grouped || path === from || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const step = activeTab(path) - activeTab(from) || path.split("/").length - from.split("/").length;
    const slide = main.current?.animate([
      { transform: `translateX(${step < 0 ? -68 : 68}px)`, opacity: .35 },
      { transform: "translateX(0)", opacity: 1 },
    ], { duration: 280, easing: "cubic-bezier(.18, .8, .24, 1)" });
    return () => slide?.cancel();
  }, [path]);

  return (
    <ViewTransition default="none" update={grouped ? { default: "none", forward: "pet-next", back: "pet-prev" } : "none"}>
      <main ref={main} className="page-inset">{children}</main>
    </ViewTransition>
  );
}
