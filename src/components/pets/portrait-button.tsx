"use client";

import { useState, type ReactNode } from "react";

export function PortraitButton({ label, className, scene, children }: {
  label: string; className?: string; scene?: string; children: ReactNode;
}) {
  const [reaction, setReaction] = useState(0);
  return (
    <button className={className ?? "portrait-play"} data-scene={scene} type="button"
      aria-label={label} onClick={() => setReaction((n) => n + 1)}>
      {children}
      {reaction > 0 && <span key={reaction} className="portrait-reply" aria-hidden="true" />}
    </button>
  );
}
