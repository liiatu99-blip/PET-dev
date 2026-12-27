"use client";

import { useEffect } from "react";

export function RememberPet({ user, home, id }: { user: string; home: string; id: string }) {
  useEffect(() => {
    try {
      // 只记录实际打开并通过鉴权的对象，不在预取或列表渲染时覆盖选择。
      localStorage.setItem(`paw:lastViewedPetId:${user}:${home}`, id);
    } catch {
      // 禁止本地存储时仍可使用档案。
    }
  }, [user, home, id]);
  return null;
}
