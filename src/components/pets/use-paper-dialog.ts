"use client";

import { useLayoutEffect, useRef } from "react";

export function usePaperDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const position = window.scrollY;
    const url = location.href;
    el.showModal();
    return () => {
      el.close();
      // 输入法和焦点改变可能滚动弹层背后的表单。
      if (url === location.href && position !== window.scrollY) {
        window.scrollTo({ top: position, behavior: "instant" });
      }
    };
  }, []);

  function dismiss(commit: () => void) {
    const el = dialog.current;
    if (!el?.open || el.inert) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      commit();
      return;
    }
    // 关闭期间仍由原生对话框拦截背景点击。重复按键和轻点只会提交一次。
    el.inert = true;
    const exit = el.animate([
      { translate: "0 0", opacity: 1 },
      { translate: "0 min(18%, 76px)", opacity: 0 },
    ], { duration: 145, easing: "ease-in", fill: "forwards" });
    const finish = () => { if (el.open) commit(); };
    exit.finished.then(finish, finish);
  }

  return { dialog, dismiss };
}
