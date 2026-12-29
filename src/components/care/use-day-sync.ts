"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function useDaySync(stamp: string, initial: string, view: "care" | "supplies" = "care") {
  const router = useRouter();
  const [checking, refresh] = useTransition();
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState({ stamp, time: initial });
  const accept = useEffectEvent((data: { stamp: string; time: string }) => {
    setOffline(false);
    if (data.stamp !== stamp) refresh(() => router.refresh());
    else setNow(data);
  });

  useEffect(() => {
    const url = view === "supplies" ? "/api/care/sync?view=supplies" : "/api/care/sync";
    let active = true;
    let running = false;
    let queued = false;
    // 断网前发出的请求即使稍后返回，也不能把当前界面误切回可提交状态。
    let generation = 0;
    const interrupted = () => { generation++; setOffline(true); };
    async function sync() {
      if (document.hidden || !active) return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      const current = generation;
      try {
        const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!active || current !== generation) return;
        if (response.status === 401 || response.status === 403) {
          window.location.replace(response.status === 401 ? "/login" : "/onboarding");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!active || current !== generation) return;
        accept(data);
      } catch {
        if (active && current === generation) interrupted();
      } finally {
        running = false;
        if (queued) {
          queued = false;
          void sync();
        }
      }
    }
    // 路由过渡期间页面可能已经可见，但焦点事件早于订阅。挂载时补一次核对。
    void sync();
    const timer = window.setInterval(sync, 30000);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("online", sync);
    window.addEventListener("offline", interrupted);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", interrupted);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [view]);
  return { time: stamp === now.stamp ? now.time : initial, checking, offline };
}
