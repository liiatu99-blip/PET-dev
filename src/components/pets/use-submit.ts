"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestId } from "@/lib/request-id";

export function useSubmit() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [conflict, setConflict] = useState(false);
  const inFlight = useRef(false);
  const receipt = useRef<string | null>(null);

  // 仅用于普通建档和创建模板。响应中断或超时时保留原编号，成功后结束本次创建。
  function create(url: string, body: FormData, success: (id: string) => void) {
    receipt.current ??= requestId();
    body.set("request", receipt.current);
    submit(url, "POST", body, (id) => {
      receipt.current = null;
      success(id);
    });
  }

  function submit(url: string, method: "POST" | "PATCH", body: FormData, success?: (id: string) => void,
    unconfirmed?: () => void) {
    if (pending || inFlight.current) return;
    inFlight.current = true;
    setConflict(false);
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch(url, { method, body, signal: AbortSignal.timeout(25000) });
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        const data = await response.json();
        if (!response.ok) {
          if (response.status >= 500) unconfirmed?.();
          setConflict(response.status === 409);
          if (response.status === 409 || response.status === 403) router.refresh();
          setError(data.error || "保存失败，请重试。");
          return;
        }
        startTransition(() => {
          success?.(data.id);
          router.refresh();
        });
      } catch {
        unconfirmed?.();
        setError("连接失败，请检查网络后重试。");
      } finally {
        inFlight.current = false;
      }
    });
  }

  return { submit, create, pending, error, conflict, clearError: () => { setError(""); setConflict(false); } };
}
