"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, PencilLine, Undo2 } from "lucide-react";
import { dayOfWeek, isPlanCompletion, logValue } from "@/lib/care/plan";
import { claimLabel, type CareClaim } from "@/lib/care/claims";
import { displayTime, type CareLog } from "@/lib/pets/history";
import { weekdays, type CareTemplate, type RecordType } from "@/lib/pets/model";
import { Sheet } from "../pets/sheet";
import { Pictogram, taskPicture } from "../pets/pictogram";
import { requestId } from "@/lib/request-id";
import { useSubmit } from "../pets/use-submit";

type Submission = {
  task: CareTemplate; day: string; action: "add" | "backfill" | "correct" | "undo";
  value?: string; time?: string; original?: CareLog;
};

type UnconfirmedCare = {
  key: string; id: string; template: string; revision: string; day: string; time: string; value: string;
};

export function useBackfillRetries() {
  const [entries, setEntries] = useState<UnconfirmedCare[]>([]);
  return {
    entries,
    remember: (entry: UnconfirmedCare) => setEntries((items) => [entry, ...items.filter((item) => item.key !== entry.key)]),
    forget: (id: string) => setEntries((items) => items.filter((item) => item.id !== id)),
  };
}

export function useCare(retries?: ReturnType<typeof useBackfillRetries>) {
  const submitter = useSubmit();
  const last = useRef<{ key: string; id: string } | null>(null);
  function save({ task, day, action, original, time, value }: Submission, success: () => void, separateFrom?: string) {
    const payload = {
      template: task.id, revision: task.revision, day, action, kind: original?.record_type ?? task.field_type ?? "boolean",
      value: value ?? "", time: time ?? "", original: original?.id ?? "",
    };
    const key = JSON.stringify(payload);
    const retry = retries?.entries.find((entry) => entry.key === key);
    // 只有确认另记时才切换编号，选中后关窗仍能重试原提交。
    const previous = last.current;
    const id = retry && retry.id !== separateFrom ? retry.id
      : previous?.key === key && previous.id !== separateFrom ? previous.id : requestId();
    last.current = { key, id };
    const data = new FormData();
    for (const [field, val] of Object.entries(payload)) data.set(field, val);
    data.set("request", id);
    submitter.submit(`/api/pets/${task.pet_unit_id}/care`, "POST", data, () => {
      last.current = null;
      if (retry) retries?.forget(retry.id);
      success();
    }, () => {
      if (retry?.id !== id && action === "backfill" && task.schedule_cron === "custom") {
        retries?.remember({ key, id, template: task.id, revision: task.revision, day, time: payload.time, value: payload.value });
      }
    });
  }
  return { ...submitter, save };
}

export function ValueField({ kind, unit, current }: { kind: RecordType; unit: string | null; current?: string }) {
  if (kind === "number") {
    return <label className="stacked">记录数值{unit ? `（${unit}）` : ""}
      <input autoComplete="off" inputMode="decimal" name="value" defaultValue={current} maxLength={15}
        placeholder="请输入数值" required />
    </label>;
  }
  if (kind === "text") {
    return <label className="stacked">观察内容
      <textarea rows={4} name="value" maxLength={500} defaultValue={current} placeholder="今天有什么小变化？" required />
    </label>;
  }
  return null;
}

type RecordProps = {
  tasks: CareTemplate[]; names: Map<string, string>; close: () => void;
  current: Map<string, CareTemplate>; logs: CareLog[]; offline: boolean; checking: boolean;
  day: string; time: string; backfill: boolean; saved: (message: string) => void;
  retries: ReturnType<typeof useBackfillRetries>;
  claims: Map<string, CareClaim>;
};

export function RecordSheet({ tasks, names, close, day, time, backfill, saved, current, logs, offline, checking, retries, claims }: RecordProps) {
  const attempts = backfill ? retries.entries.filter((entry) =>
    tasks.some((t) => t.id === entry.template && t.revision === entry.revision)) : [];
  const [choice, setChoice] = useState(attempts[0]?.template ?? tasks[0].id);
  const [date, setDate] = useState(attempts[0]?.day ?? day);
  const [openedTime] = useState(time);
  const [separateFrom, setSeparateFrom] = useState<string>();
  const { pending, error, clearError, save } = useCare(retries);
  const task = tasks.find((item) => item.id === choice) ?? tasks[0];
  const retry = attempts.find((entry) => entry.template === task.id);
  const separate = retry && separateFrom === retry.id;
  const live = current.get(task.id);
  const changed = !live?.is_active || live.revision !== task.revision;
  const todayDone = task.schedule_cron !== "custom"
    ? logs.find((row) => row.template_id === task.id && isPlanCompletion(row, day)) : undefined;
  const claim = !changed && !offline && !todayDone ? claims.get(task.id) : undefined;
  const completed = date === day ? todayDone : undefined;
  const crossed = !backfill && date !== day;
  const notToday = task.schedule_cron === "weekly" && task.weekday !== dayOfWeek(day);
  const mismatch = !!date && task.schedule_cron === "weekly" && task.weekday !== dayOfWeek(date);
  const title = `${names.get(task.pet_unit_id!) ?? "当前档案"} · ${task.title}`;
  const blocked = !!completed || changed || mismatch || !date || checking || offline;
  function commit(form: HTMLFormElement, today = false) {
    if (blocked || pending || (today && (todayDone || notToday))) return;
    const data = new FormData(form);
    const target = today ? day : date;
    const fill = backfill || (crossed && !today);
    save({ task, day: target, action: fill ? "backfill" : "add", value: String(data.get("value") ?? ""),
      time: crossed && !today ? openedTime : String(data.get("time") ?? "") },
    () => saved(fill ? `已补记 ${target.slice(5)} 的${task.title}` : `${task.title}已记好`), separateFrom);
  }
  return (
    <Sheet title={backfill ? "补记照护" : "记一笔"} close={close} pending={pending}>
      <form className="pet-form" noValidate onSubmit={(event) => {
        event.preventDefault();
        // 跨日后回车也不能替用户选择日期。
        if (!crossed) commit(event.currentTarget);
      }}>
        <fieldset className="pet-stack" disabled={pending}>
          {backfill && tasks.length > 1 ? <label className="stacked">照护任务
            <span className="care-choice">
              <span aria-hidden="true">{title}<ChevronDown size={19} /></span>
              <select name="task" value={task.id} onChange={(e) => {
                const next = attempts.find((entry) => entry.template === e.target.value);
                if (retry || next) setDate(next?.day ?? day);
                setSeparateFrom(undefined);
                clearError();
                setChoice(e.target.value);
              }}>
                {tasks.map((t) => <option key={t.id} value={t.id}>{names.get(t.pet_unit_id!)} · {t.title}</option>)}
              </select>
            </span>
          </label> : (
            <div className="care-subject"><Pictogram name={taskPicture(task.title, task.field_type)} />
              <strong>{title}</strong></div>
          )}
          {backfill && <>
            <div className="care-dates">
              <label className="stacked">日期
                <input type="date" name="day" max={day} value={date} required
                  onChange={(e) => { clearError(); setDate(e.target.value); }} />
              </label>
              <label className="stacked">时间
                <input key={retry?.id} type="time" name="time" defaultValue={retry?.time ?? openedTime} required />
              </label>
            </div>
            <small>{mismatch && task.weekday ? `这项任务安排在每周${weekdays[task.weekday - 1]}，请选择对应日期。`
              : "填写实际照护的北京时间，系统会查找当时所在的环境。"}</small>
          </>}
          {claim && !claim.mine && (date === day || crossed) &&
            <p className="care-caption" role="status">今天 · {claimLabel(claim)}{claim.preparing && "，请先和家人核对。"}</p>}
          <ValueField key={task.id} kind={task.field_type ?? "boolean"} unit={task.unit_label} current={retry?.value} />
          {retry && !changed && <small>{separate ? "确认后会新增一笔记录。" : "上次补记可能已保存。原内容再次提交只记一笔。"}
            <button type="button" className="care-edit" onClick={() => {
              clearError();
              setSeparateFrom(separate ? undefined : retry.id);
            }}>{separate ? "返回重试" : "另记一次"}</button>
          </small>}
          {completed ? <div className="care-recorded" role="status">
            <Check size={20} strokeWidth={3} />
            <div>
              <strong>今天已经记过了</strong>
              <p>{completed.handover_grant_id && "托管 · "}{completed.executor_name}
                {completed.created_at && " · " + displayTime(completed.created_at).slice(-5)}
                {" · "}{logValue(completed)}</p>
              {backfill && <small>补记其他日期时，请先修改日期。</small>}
            </div>
          </div> : changed ? <p className="form-error" role="alert">照护安排已更新，请关闭后重新选择任务。</p>
            : offline ? <p role="status" className="form-error">网络暂时断开，输入还在。联网核对后可以继续保存。</p>
            : error && <p className="form-error" role="alert">{error}</p>}
          {(completed && !backfill) || changed
            ? <button type="button" className="pet-btn wide" onClick={close}>返回照护清单</button>
            : crossed ? <>
              <small>已过北京时间零点。这笔记录从 {date} {openedTime} 开始填写，请核对照护时间。</small>
              <button type="button" className="pet-btn wide" disabled={blocked}
                onClick={(e) => commit(e.currentTarget.form!)}>
                补记到 {date}
              </button>
              <button type="button" className="care-edit" disabled={blocked || !!todayDone || notToday}
                onClick={(e) => commit(e.currentTarget.form!, true)}>
                {todayDone ? "今天已经记过了" : notToday ? "今天没有这项计划" : "作为今天的新记录"}
              </button>
            </>
            : <button type="submit" className="pet-btn wide" disabled={blocked}>
              {pending ? "正在保存…" : offline ? "等待联网" : checking ? "正在核对…" :
                separate ? "确认另记一次" : backfill ? "确认补记" : "保存记录"}
            </button>}
        </fieldset>
      </form>
    </Sheet>
  );
}

export function EditRecord({ task, log, label = "更正或撤销" }: { task: CareTemplate; log: CareLog; label?: string }) {
  const [mode, setMode] = useState<"undo" | "correct" | null>(null);
  const { pending, error, save, clearError } = useCare();
  const title = log.template_title || task.title;
  const undo = mode === "undo";
  const close = () => { clearError(); setMode(null); };
  return (
    <>
      <button type="button" className="care-edit" aria-label={label + title}
        onClick={() => setMode(log.record_type === "boolean" ? "undo" : "correct")}>
        {log.record_type === "boolean" ? <Undo2 size={16} /> : <PencilLine size={16} />}
        {log.record_type === "boolean" ? "撤销" : "更正"}
      </button>
      {mode && (
        <Sheet title={undo ? "撤销这条记录？" : "更正记录"} pending={pending} close={close}>
          <form className="pet-form" noValidate onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get("value");
            save({ task, day: log.task_date, action: mode, original: log, value: String(value ?? "") }, close);
          }}>
            <fieldset disabled={pending} className="pet-stack">
              <div className="care-review">
                <strong>{title} · {logValue(log)}</strong>
                <small>{displayTime(log.created_at)} · {log.executor_name}</small>
              </div>
              {!undo && <ValueField kind={log.record_type ?? "boolean"} unit={log.unit_label}
                current={String(log.value_number ?? log.value_text ?? "")} />}
              <small>{undo ? "撤销后不再计入完成数和趋势。原记录会保留在历史里。" : "原值和更正时间会留在历史里。"}</small>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="submit" className="pet-btn wide">
                {pending ? "正在保存…" : undo ? "确认撤销" : "保存更正"}
              </button>
              {undo ? <button type="button" onClick={close} className="care-cancel">先不撤销</button>
                : <button type="button" className="care-danger" onClick={() => { clearError(); setMode("undo"); }}>
                  撤销这条记录
                </button>}
            </fieldset>
          </form>
        </Sheet>
      )}
    </>
  );
}
