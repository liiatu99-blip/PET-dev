"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Check, Copy, Eye, Share2 } from "lucide-react";
import { Checklist } from "./checklist";
import { shanghaiTime } from "@/lib/care/plan";
import { includesWeekday, type HandPet } from "@/lib/handover/model";
import { describeTemplate, type CareTemplate } from "@/lib/pets/model";
import { Pictogram, taskPicture } from "../pets/pictogram";
import { CalendarInput } from "../pets/calendar-input";
import { Sheet } from "../pets/sheet";
import { Avatar } from "../pets/summary";

function beijingAfter(now: number, days: number) {
  const { day, time } = shanghaiTime(new Date(now + days * 86400000));
  return day + "T" + time;
}

type IssueProps = {
  units: HandPet[]; initial?: string; now: number; tasks: CareTemplate[];
  send: (data: FormData) => void; pending: boolean; error: string; close?: () => void;
};

export function Issue({ units, initial, tasks, now, send, pending, error, close }: IssueProps) {
  const [preview, setPreview] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [caregiver, setCaregiver] = useState("");
  const [petId, setPetId] = useState(initial ?? units[0].id);
  const [since] = useState(now);
  const [until, setUntil] = useState(beijingAfter(since, 1));
  const [chosen, setChosen] = useState<string[]>([]);
  const pet = units.find((unit) => unit.id === petId) ?? units[0];
  const available = tasks.filter((t) => t.pet_unit_id === pet.id)
    .sort((a, b) => Number(a.schedule_cron === "custom") - Number(b.schedule_cron === "custom") ||
      (a.planned_time ?? "24:00").localeCompare(b.planned_time ?? "24:00"));
  const day = shanghaiTime(new Date(since)).day;
  const outside = (task: CareTemplate) => task.schedule_cron === "weekly" && !!task.weekday &&
    !includesWeekday(task.weekday, day, until);
  const selected = available.filter((task) => chosen.includes(task.id) && !outside(task));
  const validEnd = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(until) && until > beijingAfter(since, 0);
  return (
    <form className="pet-form" noValidate onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      data.set("name", pet.name);
      data.set("species", pet.species);
      data.set("action", "issue");
      setPreview(false);
      send(data);
    }}>
      <fieldset className="pet-stack" disabled={pending}>
        <div className="hand-pet">
          <Avatar {...pet} avatar_url={null} />
          <label className="stacked">请朋友照看谁？
            <select name="pet" value={pet.id} onChange={(event) => {
              setPetId(event.target.value);
              setChosen([]);
              setInstructions("");
            }}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.species}</option>)}
            </select>
          </label>
        </div>
        {!available.length ? <div className="hand-empty">
          <p>这份档案还没有启用的任务。</p>
          <Link href={`/pets/${pet.id}`} className="care-more">去设置照护模板</Link>
        </div> : <>
          <label className="stacked">照护人称呼
            <input name="caregiver" value={caregiver} onChange={(e) => setCaregiver(e.target.value)} required maxLength={24} autoComplete="off" placeholder="例如 小夏" />
          </label>
          <div className="stacked">
            <label className="stacked">托管结束时间（北京时间）
              <CalendarInput name="until" withTime required value={until} onChange={setUntil} />
            </label>
            {!validEnd && <small className="form-error">请选择晚于当前时间的结束日期和时间。</small>}
            <div className="hand-durations">
              {[1, 3, 7].map((days) => <button type="button" aria-pressed={until === beijingAfter(since, days)} key={days}
                onClick={() => setUntil(beijingAfter(since, days))}>{days === 1 ? "24 小时" : days + " 天"}</button>)}
            </div>
          </div>
          <fieldset className="hand-choices">
            <legend>交给朋友的任务 <small>已选 {selected.length} 项</small></legend>
            {available.map((task) => {
              const unplanned = task.schedule_cron === "weekly" && !task.weekday;
              const checked = chosen.includes(task.id) && !outside(task);
              return (
                <label key={task.id} className="hand-option">
                  <Pictogram name={taskPicture(task.title, task.field_type)} />
                  <span><strong>{task.title}</strong><small>{describeTemplate(task)}</small>
                    {outside(task) && <small>托管期内没有这项安排</small>}</span>
                  <input type="checkbox" disabled={unplanned || outside(task)} checked={checked} name="tasks"
                    value={task.id + ":" + task.revision} onChange={() => setChosen(checked
                      ? chosen.filter((id) => id !== task.id) : [...chosen, task.id])} />
                </label>
              );
            })}
          </fieldset>
          <label className="stacked">给朋友的叮嘱（选填）
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} name="instructions" maxLength={500} rows={3}
              placeholder="例如，粮勺在柜子里，吃完记得收碗。" />
          </label>
          <div className="hand-hint">
            <Image src="/friends/mail.webp" alt="" width={41} height={34} unoptimized />
            <small>接收后，对方能看到{pet.name}的名称、物种、所选任务与当天进度，以及这段叮嘱。不会带出家庭档案或病历。</small>
          </div>
          <button type="button" className="care-edit" onClick={() => setPreview(true)}
            disabled={!selected.length || !validEnd}><Eye size={18} />预览朋友看到的内容</button>
          {preview && <Sheet title="照护人视角" close={() => setPreview(false)} pending={pending}>
            <div className="hand-preview">
              <Checklist session={{
                accepted: true, caregiver: caregiver.trim() || "朋友", instructions: instructions.trim() || null,
                day, pet: pet.name, species: pet.species, unitType: pet.unit_type,
                expires: until + ":00+08:00",
                tasks: selected.map((t) => ({
                  id: t.id, title: t.title, type: t.field_type ?? "boolean", unit: t.unit_label, own: 0, done: null,
                  time: t.planned_time, weekday: t.weekday,
                  cycle: t.schedule_cron === "weekly" || t.schedule_cron === "custom" ? t.schedule_cron : "daily",
                })),
              }} />
              <p className="hand-foot">接收后会同步当天的完成情况。</p>
              <button type="submit" className="pet-btn wide">确认生成链接</button>
              <button type="button" className="care-cancel" onClick={() => setPreview(false)}>返回修改</button>
            </div>
          </Sheet>}
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="submit" disabled={!selected.length || !validEnd} className="pet-btn wide">
            {pending ? "正在生成…" : "生成托管链接"}
          </button>
        </>}
        {close && <button type="button" className="care-cancel" onClick={close}>返回托管清单</button>}
      </fieldset>
    </form>
  );
}

export function ShareLink({ url, close }: { url: string; close: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("已复制，可以私发给照护人了。");
    } catch {
      setManual(true);
      setMessage("请长按下方链接复制。");
      requestAnimationFrame(() => { box.current?.focus(); box.current?.select(); });
    }
  }
  return (
    <Sheet title="托管链接已生成" close={close} pending={false}>
      <div className="pet-stack hand-share">
        <Image src="/friends/mail.webp" alt="" width={100} height={82} unoptimized />
        <p>请私发给照护人，先接收的人将绑定这份托管。<strong>链接只在这里显示一次。</strong>关闭后如需重发，请撤销并重新生成。</p>
        <button className="pet-btn wide" onClick={copy} type="button">
          {message.startsWith("已复制") ? <Check size={20} /> : <Copy size={20} />}复制托管链接
        </button>
        {message && <p role="status">{message}</p>}
        {manual && <textarea aria-label="托管链接" rows={4} value={url} readOnly ref={box} />}
        {typeof navigator.share === "function" && <button type="button" className="care-edit" onClick={async () => {
          try { await navigator.share({ title: "PET 限时托管", url }); }
          catch (reason) {
            if (!(reason instanceof Error && reason.name === "AbortError")) setMessage("分享未成功，请复制链接。");
          }
        }}><Share2 size={18} />分享给照护人</button>}
        <button type="button" className="care-cancel" onClick={close}>回到托管清单</button>
      </div>
    </Sheet>
  );
}
