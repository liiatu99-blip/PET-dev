import type { ReactNode } from "react";
import Image from "next/image";
import { Check, ChevronRight } from "lucide-react";
import { dayOfWeek } from "@/lib/care/plan";
import type { HandTask, Session } from "@/lib/handover/model";
import { displayTime } from "@/lib/pets/history";
import { describeTemplate } from "@/lib/pets/model";
import { Pictogram, taskPicture } from "../pets/pictogram";
import { Avatar } from "../pets/summary";

function due(task: HandTask, day: string) {
  return task.cycle !== "weekly" || task.weekday === dayOfWeek(day);
}

function TaskRow({ task, day, choose, pending }: {
  task: HandTask; day: string; choose: () => void; pending: boolean;
}) {
  const done = task.cycle !== "custom" && task.done;
  const later = !due(task, day);
  const hint = describeTemplate({ field_type: task.type, unit_label: task.unit, schedule_cron: task.cycle,
    weekday: task.weekday, planned_time: task.time });
  return (
    <li>
      <button type="button" className="care-task" onClick={choose} disabled={pending || !!done || later}>
        <Pictogram name={taskPicture(task.title, task.type)} />
        <span className="care-label">
          <strong>{task.title}</strong>
          <small>{done ? displayTime(task.done).slice(-5) + " 已完成" : hint}</small>
          {task.cycle === "custom" && task.own > 0 && <small>今天你记了 {task.own} 次</small>}
        </span>
        {done ? <span className="care-circle checked"><Check size={20} /></span>
          : later ? <small>今天不用做</small>
          : <span className="care-write">{task.type === "boolean" ? "完成" : "记录"}<ChevronRight size={18} /></span>}
      </button>
    </li>
  );
}

export function Checklist({ session, pending = false, choose, children }: {
  session: Extract<Session, { accepted: true }>; pending?: boolean; choose?: (task: HandTask) => void; children?: ReactNode;
}) {
  const { day, tasks } = session;
  const scheduled = tasks.filter((task) => due(task, day) && task.cycle !== "custom")
    .sort((a, b) => (a.time ?? "24:00").localeCompare(b.time ?? "24:00"));
  const custom = tasks.filter((task) => task.cycle === "custom");
  const later = tasks.filter((task) => !due(task, day));
  const rows = (list: HandTask[]) => <ul className="care-tasks">
    {list.map((task) => <TaskRow key={task.id} task={task} day={day} pending={pending || !choose} choose={() => choose?.(task)} />)}
  </ul>;
  return (
    <>
      <div className="hand-pet">
        <Avatar unit_type={session.unitType} species={session.species} breed={null} avatar_url={null} />
        <div><h1>{session.pet}</h1><p>{session.species} · {session.caregiver} 在照看</p></div>
      </div>
      <p className="hand-deadline">有效至 {displayTime(session.expires)}（北京时间）</p>
      {session.instructions && <section className="hand-letter">
        <h2><Image src="/friends/mail.webp" alt="" width={36} height={34} unoptimized />主人的叮嘱</h2>
        <p>{session.instructions}</p>
      </section>}
      <div className="care-heading">
        <h2>今日照护</h2>
        {choose && scheduled.length > 0 && <span className="care-count">{scheduled.filter((t) => t.done).length}/{scheduled.length}</span>}
        <small className="care-caption">{day.slice(5).replace("-", " 月 ")} 日</small>
      </div>

      {children}
      {scheduled.length ? rows(scheduled) : <p className="quiet-state">
        {tasks.length ? "今天没有固定安排。" : "主人已调整任务，请联系主人重新发送托管链接。"}
      </p>}
      {!!custom.length && <section className="care-group"><h2>按需记录<small>可以记多次</small></h2>{rows(custom)}</section>}
      {!!later.length && <section className="care-group"><h2>其他日期</h2>{rows(later)}</section>}
    </>
  );
}
