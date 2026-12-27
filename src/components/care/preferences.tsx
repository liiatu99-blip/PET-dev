"use client";

import { useState, useSyncExternalStore } from "react";
import { Bell, BellOff } from "lucide-react";
import { quietNow } from "@/lib/care/plan";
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
    setOverride(value);
    try { localStorage.setItem(key, value); } catch { /* 只保留本页的选择 */ }
  }
  return [override ?? stored, update] as const;
}

type ReminderProps = {
  storage: string; tasks: CareTemplate[]; pending: CareTemplate[]; day: string; time: string; offline: boolean;
};

function minuteOfDay(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function Reminders({ storage, tasks, pending, day, time, offline }: ReminderProps) {
  const [raw, remember] = usePreference("pet:reminders:" + storage);
  const [snooze, delay] = usePreference("pet:snooze:" + storage);
  const [open, setOpen] = useState(false);
  const [start, end] = (raw || "22:00/07:00").split("/");
  const [device, setDevice] = useDevice(storage, open);
  const enabled = !!raw || !!device?.active;
  const minute = minuteOfDay(time);
  const due = raw && !offline && !quietNow(time, start, end) &&
    !(snooze?.startsWith(day + "/") && minute < Number(snooze.slice(11)))
    ? pending.find((task) => task.planned_time && task.planned_time.slice(0, 5) <= time) : undefined;
  return (
    <>
      <button type="button" className="care-bell" aria-label="照护提醒" aria-pressed={enabled}
        onClick={() => setOpen(true)}>
        {enabled ? <Bell size={19} /> : <BellOff size={19} />}
      </button>
      {due && <div className="care-prompt" role="status">
        <span>到时间啦 · {due.title}</span>
        <button type="button" onClick={() => delay(day + "/" + (minute + 15))}>15 分钟后提醒</button>
      </div>}
      {open && <ReminderSettings raw={raw} device={device} tasks={tasks} close={() => setOpen(false)}
        saved={(newRaw, next) => {
          if (next) setDevice(next);
          remember(newRaw);
          delay("");
          setOpen(false);
        }} />}
    </>
  );
}
