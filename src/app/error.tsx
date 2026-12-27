"use client";

import Image from "next/image";
import { SignOut } from "@/components/sign-out";

export default function ErrorScreen({ reset }: { reset: () => void }) {
  return (
    <main className="page-inset grid min-h-dvh content-center gap-5">
      <Image src="/friends/lens.webp" alt="" width={96} height={76} unoptimized />
      <h1 className="section-title">暂时没能打开</h1>
      <p className="subtext">请检查网络连接后重试，或退出后重新登录。</p>
      <button className="primary-btn" onClick={reset}>重新加载</button>
      <SignOut />
    </main>
  );
}
