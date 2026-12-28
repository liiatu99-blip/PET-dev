"use client";

import { useEffect, useState, useTransition } from "react";
import { CalendarPlus } from "lucide-react";
import type { CareTemplate } from "@/lib/pets/model";
import { calendarSlots, reminderCalendar } from "@/lib/care/calendar";
import { Sheet } from "../pets/sheet";

type Device = { active: boolean; publicKey?: string | null; start?: string; end?: string; hint?: string };
const setup = "系统通知暂未开通，可以先下载日历提醒。";
const blocked = "通知权限已关闭。请在浏览器或系统设置里允许通知，或使用日历提醒。";

async function getDevice(): Promise<Device> {
  if (!window.isSecureContext) return { active: false, hint: "当前连接无法开启系统通知，可以使用日历提醒。" };
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    return { active: false, hint: "这个浏览器暂时不能接收系统通知。苹果手机可尝试添加到主屏幕后再打开。" };
  }
  try {
    const response = await fetch("/api/care/reminders", { cache: "no-store", signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error();
    const config: Device = await response.json();
    if (!config.publicKey) return { active: false, hint: setup };
    if (Notification.permission === "denied") return config.active ? { ...config, hint: blocked } : { active: false, hint: blocked };
    return config;
  } catch {
    return { active: false, hint: "无法核对系统通知，请联网后再试。" };
  }
}

export function useDevice(storage: string, open: boolean) {
  const [device, setDevice] = useState<Device>();
  useEffect(() => {
    let current = true;
    void getDevice().then((state) => { if (current) setDevice(state); });
    return () => { current = false; };
  }, [storage, open]);
  return [device, setDevice] as const;
}

async function subscribe(publicKey: string) {
  // 权限请求必须由用户主动保存设置触发。页面挂载时不请求授权。
  if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") return null;
  await navigator.serviceWorker.register("/pet-sw.js", { scope: "/" });
  let timer: number | undefined;
  const worker = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("服务暂不可用")), 8000);
  })]).finally(() => window.clearTimeout(timer));
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  const sub = await worker.pushManager.getSubscription();
  if (sub?.options.applicationServerKey) {
    const old = new Uint8Array(sub.options.applicationServerKey);
    if (old.length === key.length && key.every((value, i) => old[i] === value)) return sub;
    await sub.unsubscribe();
  }
  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function Calendar({ tasks }: { tasks: CareTemplate[] }) {
  const slots = calendarSlots(tasks);
  const [downloaded, setDownloaded] = useState(false);
  if (!slots.length) return <small>先在照护模板里设置每天或每周的计划时间，就能用日历提醒。</small>;
  return (
    <div className="care-calendar">
      <button type="button" onClick={() => {
        const data = reminderCalendar(slots, new Date());
        const file = URL.createObjectURL(new Blob([data], { type: "text/calendar;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = file;
        link.download = "PET-照护提醒.ics";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(file), 60000);
        setDownloaded(true);
      }}><CalendarPlus size={20} />下载日历提醒</button>
      <small>全家共 {slots.length} 个固定时段。导入后由手机日历提醒，不含名字。日历不会跟随打卡、改期或免打扰自动更新。</small>
      {downloaded && <p role="status">请打开下载的日历文件，导入后检查提醒权限。更新计划时记得删除旧日程。</p>}
    </div>
  );
}

type Props = {
  device?: Device; raw: string | null; tasks: CareTemplate[];
  close: () => void; saved: (raw: string, device?: Device) => void;
};

export function ReminderSettings({ device, raw, tasks, close, saved }: Props) {
  const [enable, setEnable] = useState(!!raw);
  const [push, setPush] = useState<boolean>();
  const [error, setError] = useState("");
  const [pending, startSave] = useTransition();
  const system = push ?? device?.active ?? false;
  const [start, end] = raw ? raw.split("/") : [device?.start ?? "22:00", device?.end ?? "07:00"];
  return (
    <Sheet title="照护提醒" pending={pending} close={close}>
      <form className="pet-form pet-stack reminder-form" aria-busy={pending} onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const from = form.get("start");
        const to = form.get("end");
        if ((enable || system) && (!from || !to || from === to)) {
          setError("请选择不同的开始和结束时间。");
          return;
        }
        setError("");
        startSave(async () => {
          const local = enable ? from + "/" + to : "";
          if (!device?.publicKey || (!system && !device.active)) return saved(local);
          try {
            const subscription = system ? await subscribe(device.publicKey) : null;
            if (system && !subscription) { setError(blocked); return; }
            const response = await fetch("/api/care/reminders", {
              method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(10000),
              body: JSON.stringify({ action: system ? "on" : "off", start: from, end: to, subscription }),
            });
            const result = await response.json();
            if (!response.ok) { setError(result.error ?? "保存失败，请稍后再试。"); return; }
            if (!system) {
              void navigator.serviceWorker.getRegistration("/").then(async (reg) =>
                (await reg?.pushManager.getSubscription())?.unsubscribe()).catch(() => undefined);
            }
            saved(local, result);
          } catch {
            setError("未能连接系统通知，请检查网络和通知权限。也可以关闭此项，使用日历提醒。");
          }
        });
      }}>
        <div>
          <div className="pet-row">
            <strong>首页提醒</strong>
            <button type="button" className="pet-switch" role="switch" aria-label="开启首页提醒" disabled={pending}
              aria-checked={enable} onClick={() => setEnable(!enable)}>{enable ? "已开启" : "未开启"}</button>
          </div>
          <small>在照护页提醒全家到点的任务。推迟 15 分钟只影响本机首页的这一项。</small>
        </div>
        <div>
          <div className="pet-row">
            <strong>系统通知</strong>
            {device?.publicKey && <button type="button" className="pet-switch" role="switch" aria-label="开启系统通知"
              disabled={pending} aria-checked={system} onClick={() => { setPush(!system); setError(""); }}>{system ? "已开启" : "未开启"}</button>}
          </div>
          <small>{!device ? "正在检查本机支持情况…" : device.hint ||
            "本机接收全家的到点提醒。只提醒还没记录的计划，通知中不显示名字。退出登录后停止。"}</small>
        </div>
        {(enable || system) && <fieldset className="care-dates">
          <legend>免打扰时段 · 北京时间</legend>
          <label className="stacked">开始<input type="time" aria-label="免打扰开始" name="start" required defaultValue={start} /></label>
          <label className="stacked">结束<input type="time" aria-label="免打扰结束" name="end" required defaultValue={end} /></label>
        </fieldset>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <button type="submit" className="pet-btn wide" disabled={pending}>{pending ? "正在保存…" : "保存设置"}</button>
        <Calendar tasks={tasks} />
      </form>
    </Sheet>
  );
}
