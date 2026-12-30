"use client";

import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, History } from "lucide-react";
import { dailyPlan, logValue } from "@/lib/care/plan";
import { currentClaims, type CareTeam } from "@/lib/care/claims";
import { displayTime, type CareLog } from "@/lib/pets/history";
import { memberCounts, type CareTemplate, type PetSummary } from "@/lib/pets/model";
import { Weigh } from "../pets/growth";
import { Avatar } from "../pets/summary";
import { taskPicture, Pictogram } from "../pets/pictogram";
import { FirstPet } from "./first-pet";
import { Reminders, usePreference } from "./preferences";
import { EditRecord, RecordSheet, useBackfillRetries, useCare } from "./record";
import type { SupplySummary } from "@/lib/supplies/model";
import { useDaySync } from "./use-day-sync";
import { TaskAction } from "./task-action";

type Props = {
  home: string; user: string; units: PetSummary[]; tasks: CareTemplate[]; logs: CareLog[];
  day: string; time: string; stamp: string; supplies: SupplySummary | null;
  team: CareTeam | null; recheckAfter?: number;
};

function PetPicker({ units, focus, select }: {
  units: PetSummary[]; focus: string; select: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  const overflow = units.length > 3;

  function pageRail() {
    const rail = list.current;
    if (!rail) return;
    rail.scrollTo({
      left: atEnd ? 0 : rail.scrollLeft + rail.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  useEffect(() => {
    const rail = list.current;
    if (!rail) return;
    const position = () => setAtEnd(rail.scrollWidth - rail.scrollLeft - rail.clientWidth < 2);
    const reveal = () => {
      const button = rail.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      if (!button) {
        rail.scrollLeft = 0;
        return;
      }
      const left = button.offsetLeft;
      if (left < rail.scrollLeft || left + button.offsetWidth > rail.scrollLeft + rail.clientWidth) {
        rail.scrollLeft = left + (button.offsetWidth - rail.clientWidth) / 2;
      }
    };
    reveal();
    const resize = new ResizeObserver(() => { reveal(); position(); });
    resize.observe(rail);
    rail.addEventListener("scroll", position);
    return () => {
      resize.disconnect();
      rail.removeEventListener("scroll", position);
    };
  }, [focus, units]);
  const counts = memberCounts(units);
  return (
    <div className="care-picker" data-many={overflow || undefined} role="group" aria-label="选择照护对象">
      <button type="button" className="care-all" aria-pressed={!focus} onClick={() => {
        if (list.current) list.current.scrollLeft = 0;
        select("");
      }}>
        <Image src="/friends/house.webp" width={50} height={50} alt="" unoptimized />
        <span>全家</span>
      </button>
      <div ref={list} className="care-rail">
        {units.map((pet) => (
          <button type="button" key={pet.id} aria-pressed={focus === pet.id} onClick={() => select(pet.id)}>
            <Avatar {...pet} count={counts.get(pet.id) ?? 0} />
            <span>{pet.name}</span>
          </button>
        ))}
        <Link href="/pets/new" transitionTypes={["forward"]} aria-label="新建档案">
          <Plus size={25} /><span>添加</span>
        </Link>
      </div>
      {overflow && <button type="button" className="care-shift" aria-label={atEnd ? "返回第一组档案" : "查看下一组档案"}
        onClick={pageRail}>{atEnd ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}</button>}
    </div>
  );
}

export function Daily({ home, user, units, tasks, logs, day, time: initial, stamp, supplies, team, recheckAfter }: Props) {
  const storage = user + ":" + home;
  const [chosen, remember] = usePreference("paw:lastViewedPetId:" + storage);
  const { time, offline, checking } = useDaySync(stamp, initial, "care", recheckAfter);
  const { save, pending, error, clearError } = useCare();
  const [modal, setModal] = useState<{ tasks: CareTemplate[]; backfill: boolean } | null>(null);
  // 弹窗草稿和待确认的补记只留在本页内存，切换账号或家庭时随 Daily 清理。
  const retries = useBackfillRetries();
  const [feedback, setFeedback] = useState("");
  const [action, setAction] = useState("");
  const names = new Map(units.map((pet) => [pet.id, pet.name]));
  const fromNotification = useSearchParams().get("view") === "family";
  const focus = fromNotification ? "" : chosen === "" || (chosen && names.has(chosen)) ? chosen : units[0]?.id ?? "";
  const focusName = names.get(focus) ?? "";
  const plan = dailyPlan(day, tasks, logs, focus);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const backfill = plan.active.filter((t) => t.schedule_cron !== "weekly" || t.weekday);
  const path = focus ? "/pets/" + focus : "/pets";
  const latest = plan.completed[0];
  const done = plan.total > 0 && !plan.pending.length;
  const family = focus && units.length > 1 ? dailyPlan(day, tasks, logs, "") : plan;
  const claims = currentClaims(team, family.pending, day);
  const elsewhere = focus && !plan.pending.length ? family.pending.length : 0;

  function select(id: string) {
    remember(id);
    if (fromNotification) {
      const url = new URL(window.location.href);
      url.searchParams.delete("view");
      window.history.replaceState(null, "", url);
    }
    clearError();
    setFeedback("");
  }

  // 系统通知只携带全家视图标志。复用当前照护页时不关闭正在填写的表单。
  const showFamily = useEffectEvent(() => select(""));
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.data === "pet:show-family") showFamily();
    }
    navigator.serviceWorker?.addEventListener("message", receive);
    return () => navigator.serviceWorker?.removeEventListener("message", receive);
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  function saved(message: string) {
    setModal(null);
    setFeedback(message);
    setAction("");
  }

  function start(task: CareTemplate) {
    clearError();
    if ((task.field_type ?? "boolean") === "boolean") {
      setAction(task.id);
      save({ task, day, action: "add" }, () => saved(task.title + "已完成"));
    } else {
      setModal({ tasks: [task], backfill: false });
    }
  }

  function taskRow(task: CareTemplate) {
    const lead = plan.pending[0]?.id === task.id;
    const available = !offline && !checking;
    const slot = task.planned_time?.slice(0, 5);
    const custom = task.schedule_cron === "custom";
    const immediate = (task.field_type ?? "boolean") === "boolean";
    const mark = !custom && immediate;
    const unit = task.field_type === "number" && task.unit_label;
    const subject = !focus && names.get(task.pet_unit_id!);
    const info = [!custom && slot, unit || (task.field_type === "text" ? "文字观察" : "")].filter(Boolean).join(" · ");
    const name = (focus ? "" : names.get(task.pet_unit_id!) + "的") + task.title;
    const claim = claims.get(task.id);
    const shared = !!team?.shared && !custom;
    const picture = taskPicture(task.title, task.field_type);
    const status = claim?.preparing ? "待记录" : claim || (available && slot && slot <= time) ? "待确认" : "接下来";
    return (
      <li key={task.id} className={lead ? "care-next" : undefined}>
        <TaskAction key={task.revision + (claim?.claim_id ?? "") + (claim?.preparing ?? "")}
          home={home} user={user} day={day} task={task} name={name} lead={lead}
          shared={shared} claim={claim} busy={pending || checking} offline={offline} record={() => start(task)}>
          <Pictogram name={shared && picture === "check" ? "notes" : picture} />
          <span className="care-label">
            <strong>{task.title}</strong>
            {(lead || subject || info) && <small>
              {lead && <b>{status}</b>}
              {subject}{subject && info && " · "}{info && <span className="care-time">{info}</span>}
            </small>}
          </span>
          {pending && action === task.id ? <span>保存中…</span> : mark
            ? <span className="care-circle" aria-hidden="true" /> : <span className="care-write">
              {custom ? <Plus size={19} /> : null}记录{!custom && <ChevronRight size={18} />}
            </span>}
        </TaskAction>
      </li>
    );
  }

  const hasShopping = !!supplies && !!(supplies.waiting || supplies.claimed);
  const supplyLink = (
    <Link className="care-supplies" data-active={hasShopping || undefined} href="/supplies" transitionTypes={["forward"]}>
      <Pictogram name="notes" /><strong>全家补货单</strong>
      <span>{!supplies ? "暂时无法同步" : hasShopping ? [
        supplies.waiting ? supplies.waiting + " 件待买" : "",
        supplies.claimed ? supplies.claimed + " 件已接手" : "",
      ].filter(Boolean).join(" · ") : "缺什么，记一笔"}</span><ChevronRight size={17} />
    </Link>
  );

  if (!units.length) return <>
    {hasShopping && supplyLink}
    <FirstPet home={home} created={(id) => {
      remember(id);
      setFeedback("档案建好了，今天从这里开始。");
    }} />
  </>;
  return (
    <div className="daily pets">
      <PetPicker units={units} focus={focus} select={select} />
      {Array.from(focusName).length > 3 && <p className="care-focus">正在照护 · <b>{focusName}</b></p>}
      {hasShopping && supplyLink}
      <div className="care-heading">
        <h2>今日待办</h2>
        {plan.total > 0 && <span className="care-count" data-large={plan.total > 99 || undefined} aria-label={`已完成 ${plan.finished} 项，共 ${plan.total} 项`}>
          <span>已做 </span>{plan.finished} / {plan.total}
        </span>}
        <button type="button" className="care-later" disabled={!backfill.length}
          onClick={() => { clearError(); setModal({ tasks: backfill, backfill: true }); }}>
          <History size={17} />补记
        </button>
        <Reminders key={day} storage={storage} tasks={tasks} day={day} pending={family.pending} time={time} claims={claims}
          paused={offline || checking} names={names} focus={focus} showFamily={() => select("")} />
      </div>
      {checking && <p role="status" className="care-caption">正在核对家人的记录…</p>}
      {offline && <p className="form-error" role="status">暂时无法同步。联网后会自动核对，请先和家人确认。</p>}
      {!offline && !team && !!plan.pending.length && <p className="form-error" role="status">
        暂时无法核对接手情况，请先和家人确认。
      </p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {feedback && <div className="care-toast" role="status"><Check size={18} />{feedback}</div>}
      <section key={day + focus} className="care-page" aria-label="照护清单">
        {latest && (!done || plan.custom.length > 0) && (
          <a className="care-latest" href="#today-records" aria-label="查看今天已记录的照护">
            <Check size={19} strokeWidth={3} aria-hidden="true" />
            <span className="care-receipt">
              <span><b>{latest.handover_grant_id && "托管 · "}{latest.executor_name}</b>
                {latest.created_at && <time> {displayTime(latest.created_at).slice(-5)}</time>}</span>
              <span>{!focus && names.get(latest.pet_unit_id!) + "的"}
                {latest.template_title || byId.get(latest.template_id ?? "")?.title || "照护记录"}
                {latest.value_number !== null && <strong> {logValue(latest)}</strong>}
              </span>
            </span>
            <ChevronRight size={17} />
          </a>
        )}
        {!!plan.pending.length && <ul className="care-tasks">{plan.pending.map(taskRow)}</ul>}
        {plan.unplanned.map((task) => (
          <Link className="care-week" key={task.id} href={`/pets/${task.pet_unit_id}`}>
            {task.title}还没选星期，去设置<ChevronRight size={17} />
          </Link>
        ))}
        {!plan.pending.length && (
          <div className="care-clear">
            <Image src={done ? "/friends/love.webp" : "/friends/pencil.webp"} width={60} height={60} unoptimized alt="" />
            <div>
              <strong>{done ? (elsewhere ? names.get(focus) + "今天的计划都完成啦！" : "今天的计划都完成啦！")
                : plan.active.length ? "今天没有固定安排" : "还没有照护安排"}</strong>
              {elsewhere > 0 && <button type="button" className="care-elsewhere" onClick={() => select("")}>全家还有 {elsewhere} 项待办<ChevronRight size={16} /></button>}
              {!plan.active.length && <Link href={path} transitionTypes={["forward"]}>
                {focus ? "添加照护模板" : "选择档案，添加照护模板"}<ChevronRight size={16} />
              </Link>}
            </div>
          </div>
        )}
        {!hasShopping && supplyLink}
        {plan.custom.length > 0 && (
          <section className="care-group">
            <h2>随手记 <small>一天可以记多次</small></h2>
            <ul className="care-tasks">{plan.custom.map(taskRow)}</ul>
          </section>
        )}
        {plan.completed.length > 0 && (
          <section className="care-group" id="today-records" tabIndex={-1}>
            <h2>今天已记录</h2>
            <ul className="care-entries">
              {plan.completed.map((log) => {
                const task = byId.get(log.template_id ?? "");
                return (
                  <li key={log.id}>
                    <span className="care-circle checked" aria-hidden="true"><Check size={22} strokeWidth={3.5} /></span>
                    <Link href={`/pets/${log.pet_unit_id}?tab=history`} className="care-label" transitionTypes={["forward"]}>
                      <strong>{!focus && names.get(log.pet_unit_id!) + " · "}{log.template_title ?? task?.title ?? "照护记录"}</strong>
                      {(log.value_number !== null || log.value_text) && <span>{logValue(log)}</span>}
                      <small>{log.handover_grant_id && "托管 · "}{log.executor_name}{log.created_at && " · " + displayTime(log.created_at).slice(-5)}</small>
                    </Link>
                    {task && log.executor_user_id === user && log.record_type
                      ? <EditRecord task={task} log={log} />
                      : log.measurement === "weight" && !log.template_id && log.executor_user_id === user
                        ? <Weigh id={log.pet_unit_id!} name={names.get(log.pet_unit_id!)!} unit={log.unit_label ?? "克"} log={log} />
                        : <ChevronRight size={18} aria-hidden="true" />}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {!!plan.active.length && (
          <Link href={path} className="care-more" transitionTypes={["forward"]}>
            {focus ? "管理照护模板" : "查看全部档案"}<ChevronRight size={16} />
          </Link>
        )}
      </section>
      {modal && <RecordSheet {...modal} day={day} time={time} names={names} retries={retries} claims={claims}
        current={byId} logs={logs} offline={offline} checking={checking} close={() => setModal(null)} saved={saved} />}
    </div>
  );
}
