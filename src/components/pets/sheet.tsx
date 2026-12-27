"use client";

import { useId, type ReactNode } from "react";
import { usePaperDialog } from "./use-paper-dialog";
import { X } from "lucide-react";

export function Sheet({ title, close, pending, children }: {
  title: string; close: () => void; pending: boolean; children: ReactNode;
}) {
  const { dialog, dismiss } = usePaperDialog();
  const id = useId();
  return (
    <dialog ref={dialog} aria-labelledby={id} className="pet-sheet pets"
      onCancel={(e) => { e.preventDefault(); if (!pending) dismiss(close); }}>
      <div className="pet-row">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-action" aria-label="关闭" onClick={() => dismiss(close)} disabled={pending}>
          <X size={23} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
