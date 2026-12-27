"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Pictogram, taskPicture } from "./pictogram";
import {
  describeTemplate, fieldTypes, schedules, weekdays, type CareTemplate, type RecordType, type TemplateFields,
} from "@/lib/pets/model";
import { Sheet } from "./sheet";
import { useSubmit } from "./use-submit";

export function QuickSetup({ id, choices, close }: { id: string; choices: TemplateFields[]; close?: () => void }) {
  const router = useRouter();
  const [empty, setEmpty] = useState(false);
  const { create, pending, error } = useSubmit();
  const finish = close ?? (() => router.replace(`/pets/${id}`));
  const content = (
    <section className="quick-setup">
      {!close && <h2>档案已保存</h2>}
      <p>{close ? "只列出还没添加的任务。" : "为这份档案勾选常用的照护任务，以后也可以调整。"}</p>
      <form onChange={(e) => setEmpty(!e.currentTarget.querySelector("input:checked"))} onSubmit={(e) => {
        e.preventDefault();
        create(`/api/pets/${id}/templates`, new FormData(e.currentTarget), finish);
      }}>
        <input type="hidden" name="operation" value="presets" />
        <fieldset disabled={pending}>
          {choices.map((choice) => (
            <label key={choice.title}>
              <input type="checkbox" name="preset" value={choice.title} defaultChecked />
              <Pictogram name={taskPicture(choice.title, choice.field_type)} />
              <span><strong>{choice.title}</strong><small>{describeTemplate(choice)}</small></span>
            </label>
          ))}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="pet-btn wide" disabled={pending || empty}>
          {pending ? "正在添加…" : empty ? "请先勾选任务" : close ? "添加所选模板" : "一键添加常用照护模板"}
        </button>
        {!close && !pending && <Link href={`/pets/${id}`} replace className="skip-setup">跳过</Link>}
      </form>
    </section>
  );
  return close ? <Sheet title="常用照护模板" close={close} pending={pending}>{content}</Sheet> : content;
}

function TemplateEditor({ url, template, close, individual }: { individual: boolean; url: string; template?: CareTemplate; close: () => void }) {
  const [weight, setWeight] = useState(template?.tracks_weight ?? false);
  const [unit, setUnit] = useState(template?.unit_label ?? "");
  const [weekday, setWeekday] = useState(String(template?.weekday ?? ""));
  const [time, setTime] = useState(template?.planned_time?.slice(0, 5) ?? "");
  const [cycle, setCycle] = useState(template?.schedule_cron ?? "daily");
  const [kind, setKind] = useState<RecordType>(template?.field_type ?? "boolean");
  const { submit, create, pending, error, conflict } = useSubmit();
  return (
    <Sheet title={template ? "编辑模板" : "新增模板"} close={close} pending={pending}>
      <form noValidate className="pet-form" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        if (template) {
          form.set("revision", template.revision);
          submit(url, "PATCH", form, close);
        } else create(url, form, close);
      }}>
        <fieldset disabled={pending} className="pet-stack">
          {template && <input type="hidden" name="template_id" value={template.id} />}
          <label className="stacked">任务名称
            <input name="title" required maxLength={60} defaultValue={template?.title} placeholder="如喂粮量" />
          </label>
          <label className="stacked">记录类型
            <select name="field_type" value={kind} onChange={(e) => setKind(e.target.value as RecordType)}>
              {Object.entries(fieldTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {kind === "number" &&
            <label className="stacked">单位（选填）
              <input name="unit_label" maxLength={16} value={unit} onChange={(e) => setUnit(e.target.value)}
                placeholder="如克、升、°C" />
            </label>}
          <input type="hidden" name="tracks_weight" value={String(individual && kind === "number" && weight)} />
          {individual && kind === "number" && <label className="track-growth">
            <input type="checkbox" checked={weight} onChange={(e) => setWeight(e.target.checked)} />
            <span>同步到体重曲线<small>用于称重任务，单位填写克或千克</small></span>
          </label>}
          <label className="stacked">周期
            <select name="schedule_cron" value={cycle} onChange={(e) => setCycle(e.target.value)}>
              {Object.entries(schedules).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {cycle === "weekly" && (
            <label className="stacked">星期
              <select name="weekday" value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                <option value="" disabled>每周哪一天？</option>
                {weekdays.map((day, index) => <option key={day} value={index + 1}>星期{day}</option>)}
              </select>
            </label>
          )}
          {cycle === "custom" ? <small>按需记录不计入每天的待办，一天可以记多次。</small> : (
            <label className="stacked">计划时间（选填）
              <input type="time" name="planned_time" value={time} onChange={(e) => setTime(e.target.value)} />
              <small>按北京时间安排。早晚各一次，请分别建两个模板。</small>
            </label>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          {conflict ? <button type="button" className="pet-btn wide" onClick={close}>返回核对模板</button> :
            <button type="submit" className="pet-btn wide">{pending ? "正在保存…" : "保存模板"}</button>}
        </fieldset>
      </form>
    </Sheet>
  );
}


export function Templates({ id, templates, choices, individual }: { individual: boolean; id: string; templates: CareTemplate[]; choices: TemplateFields[] }) {
  const available = choices.filter((choice) => !templates.some((t) => t.title === choice.title));
  const url = `/api/pets/${id}/templates`;
  const [editing, setEditing] = useState<CareTemplate | "new" | "presets" | null>(null);
  const { submit, pending, error } = useSubmit();
  function toggle(template: CareTemplate) {
    const body = new FormData();
    body.set("template_id", template.id);
    body.set("revision", template.revision);
    body.set("is_active", String(!template.is_active));
    submit(url, "PATCH", body);
  }
  return (
    <section>
      <div className="pet-row pet-section-heading">
        <h2>照护表单</h2>
        <button type="button" onClick={() => setEditing("new")} className="pet-btn">
          <Plus size={19} aria-hidden="true" />新增模板
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <ul className="template-rows" aria-busy={pending}>
        {templates.map((t) => (
          <li key={t.id}>
            <Pictogram name={taskPicture(t.title, t.field_type)} />
            <div className="template-info"><strong>{t.title}</strong><small>{describeTemplate(t)}{t.tracks_weight && " · 体重"}</small></div>
            <button className="icon-action" type="button" aria-label={`编辑${t.title}`} disabled={pending} onClick={() => setEditing(t)}>
              编辑
            </button>
            <button type="button" role="switch" aria-checked={!!t.is_active} disabled={pending}
              aria-label={`${t.is_active ? "停用" : "启用"}${t.title}`}
              className="pet-switch" onClick={() => toggle(t)}>{t.is_active ? "停用" : "启用"}</button>
          </li>
        ))}
      </ul>
      {!templates.length && <p className="quiet-state">还没有照护模板。</p>}
      {available.length > 0 && (
        <button type="button" className="suggest-templates" aria-haspopup="dialog" onClick={() => setEditing("presets")}>
          <Pictogram name="notes" /><span>从常用模板添加</span>
        </button>
      )}
      {editing === "presets"
        ? <QuickSetup id={id} choices={available} close={() => setEditing(null)} />
        : editing && <TemplateEditor individual={individual} url={url} template={editing === "new" ? undefined : editing}
            close={() => setEditing(null)} />}
    </section>
  );
}
