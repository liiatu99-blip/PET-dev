"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, PencilLine, Undo2 } from "lucide-react";
import { dayOfWeek, isPlanCompletion, logValue } from "@/lib/care/plan";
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

export function useCare() {
  const submitter = useSubmit();
  const last = useRef<{ key: string; id: string } | null>(null);
  function save({ task, day, action, original, time, value }: Submission, success: () => void) {
    const payload = {
      template: task.id, revision: task.revision, day, action, kind: original?.record_type ?? task.field_type ?? "boolean",
      value: value ?? "", time: time ?? "", original: original?.id ?? "",
    };
    const key = JSON.stringify(payload);
    if (last.current?.key !== key) last.current = { key, id: requestId() };
    const data = new FormData();
    for (const [field, val] of Object.entries(payload)) data.set(field, val);
    data.set("request", last.current.id);
    submitter.submit(`/api/pets/${task.pet_unit_id}/care`, "POST", data, () => {
      last.current = null;
      success();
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
};

export function RecordSheet({ tasks, names, close, day, time, backfill, saved, current, logs, offline, checking }: RecordProps) {
  const [choice, setChoice] = useState(tasks[0].id);
  const [date, setDate] = useState(day);
  const { pending, error, clearError, save } = useCare();
  const task = tasks.find((item) => item.id === choice) ?? tasks[0];
  const live = current.get(task.id);
  const changed = !live?.is_active || live.revision !== task.revision;
  const completed = task.schedule_cron !== "custom" && date === day
    ? logs.find((row) => row.template_id === task.id && isPlanCompletion(row, date)) : undefined;
  const mismatch = !!date && task.schedule_cron === "weekly" && task.weekday !== dayOfWeek(date);
  const title = `${names.get(task.pet_unit_id!) ?? "当前档案"} · ${task.title}`;
  const blocked = !!completed || changed || mismatch || !date || checking || offline;
  return (
    <Sheet title={backfill ? "补记照护" : "记一笔"} close={close} pending={pending}>
      <form className="pet-form" noValidate onSubmit={(event) => {
        event.preventDefault();
        if (blocked) return;
        const form = new FormData(event.currentTarget);
        save({ task, day: date, action: backfill ? "backfill" : "add",
          value: String(form.get("value") ?? ""), time: String(form.get("time") ?? "") },
        () => saved(backfill ? `已补记 ${date.slice(5)} 的${task.title}` : `${task.title}已记好`));
      }}>
        <fieldset className="pet-stack" disabled={pending}>
          {backfill && tasks.length > 1 ? <label className="stacked">照护任务
            <span className="care-choice">
              <span aria-hidden="true">{title}<ChevronDown size={19} /></span>
              <select name="task" value={task.id} onChange={(e) => { clearError(); setChoice(e.target.value); }}>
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
                <input type="time" name="time" defaultValue={time} required />
              </label>
            </div>
            <small>{mismatch && task.weekday ? `这项任务安排在每周${weekdays[task.weekday - 1]}，请选择对应日期。`
              : "填写实际照护的北京时间，系统会查找当时所在的环境。"}</small>
          </>}
          <ValueField key={task.id} kind={task.field_type ?? "boolean"} unit={task.unit_label} />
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
            : <button type="submit" className="pet-btn wide" disabled={blocked}>
              {pending ? "正在保存…" : offline ? "等待联网" : checking ? "正在核对…" : backfill ? "确认补记" : "保存记录"}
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
