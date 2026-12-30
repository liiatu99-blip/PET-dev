"use client";

import { useState, useSyncExternalStore } from "react";
import { Bell, BellOff } from "lucide-react";
import { homeReminders } from "@/lib/care/snooze";
import { quietNow } from "@/lib/care/plan";
import { claimLabel, type CareClaim } from "@/lib/care/claims";
import { ReminderSettings, useDevice } from "./reminder-settings";
import type { CareTemplate } from "@/lib/pets/model";

function listen(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

export function usePreference(key: string) {
  const stored = useSyncExternalStore(listen, () => {
    try { return localStorage.getItem(key); } catch { return null; }
  }, () => null);
  // 无本地存储权限也能在本页切换档案和提示。
  const [override, setOverride] = useState<string | null>(null);
  function update(value: string) {
    try {
      localStorage.setItem(key, value);
      setOverride(null);
      // 浏览器的原生 storage 事件只通知其他页面。
      window.dispatchEvent(new Event("storage"));
    } catch { setOverride(value); }
  }
  return [override ?? stored, update] as const;
}

type ReminderProps = {
  storage: string; tasks: CareTemplate[]; pending: CareTemplate[]; day: string; time: string; paused: boolean;
  names: Map<string, string>; focus: string; showFamily: () => void;
  claims: Map<string, CareClaim>;
};

export function Reminders({ storage, tasks, pending, day, time, paused, names, focus, showFamily, claims }: ReminderProps) {
  const [raw, remember] = usePreference("pet:reminders:" + storage);
  const [snoozed, delay] = usePreference("pet:snooze:v2:" + storage);
  const [open, setOpen] = useState(false);
  const [start, end] = (raw || "22:00/07:00").split("/");
  const [device, setDevice] = useDevice(storage, open);
  const enabled = !!raw || !!device?.active;
  const { due, snooze } = homeReminders(pending, day, time, snoozed);
  const first = raw && !paused && !quietNow(time, start, end) ? due[0] : undefined;
  const otherCount = !raw && !paused && focus ? due.filter((task) => task.pet_unit_id !== focus).length : 0;

  function reminder(task: CareTemplate) {
    const subject = names.get(task.pet_unit_id!);
    const claim = claims.get(task.id);
    return (
      <div key={task.id} className="care-due-item">
        <span id={"reminder-" + task.id}>{task.planned_time?.slice(0, 5)} · {subject} · {task.title}
          {claim && <small className="care-due-claim">{claimLabel(claim)}</small>}
        </span>
        <button type="button" aria-describedby={"reminder-" + task.id} onClick={() => delay(snooze(task))}>
          15 分钟后提醒
        </button>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="care-bell" aria-label="照护提醒" aria-pressed={enabled}
        onClick={() => setOpen(true)}>
        {enabled ? <Bell size={19} /> : <BellOff size={19} />}
      </button>
      {otherCount > 0 && <button type="button" className="care-other-due" onClick={showFamily}>
        其他伙伴有 {otherCount} 项已到点，查看全家
      </button>}
      {first && <div className="care-prompt" role="status">
        <div>
          <strong>全家有 {due.length} 项到点</strong>
          {focus && <button type="button" onClick={showFamily}>查看全家</button>}
        </div>
        {reminder(first)}
        {due.length > 1 && <details>
          <summary>另有 {due.length - 1} 项到点</summary>
          {due.slice(1).map(reminder)}
        </details>}
      </div>}
      {open && <ReminderSettings raw={raw} device={device} tasks={tasks} close={() => setOpen(false)}
        saved={(newRaw, next) => {
          if (next) setDevice(next);
          remember(newRaw);
          if (!newRaw) delay("");
          setOpen(false);
        }} />}
    </>
  );
}
