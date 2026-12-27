"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { firstPlan } from "@/lib/care/first";
import { speciesArt, unitTypes, weekdays, type UnitType } from "@/lib/pets/model";
import { Avatar } from "../pets/summary";
import { useSubmit } from "../pets/use-submit";

const names: Record<UnitType, string> = { individual: "比如，年糕", group: "比如，灯鱼群", habitat: "比如，客厅草缸" };
const groups = ["一只", "一群", "生活环境"];

function FirstTasks({ kind, species }: { kind: UnitType; species: string }) {
  const plan = firstPlan(species, kind);
  const [skip, setSkip] = useState<string[]>([]);
  return (
    <fieldset className="first-tasks">
      <legend>想记下哪些事？</legend>
      <small>时间可以改，也可以取消勾选。</small>
      {plan.map((task, i) => {
        const checked = !skip.includes(task.title);
        const cycle = task.weekday ? "周" + weekdays[task.weekday - 1] : task.schedule_cron === "custom" ? "按需" : "每日";
        return (
          <div key={task.title} className="first-task">
            <label>
              <input className="sr-only" type="checkbox" name="task" value={i} checked={checked}
                onChange={() => setSkip(checked ? [...skip, task.title] : skip.filter((key) => key !== task.title))} />
              <span className="care-circle" aria-hidden="true">{checked && <Check size={20} strokeWidth={3.2} />}</span>
              <span>{task.title}<small>{cycle}{task.unit_label && " · " + task.unit_label}</small></span>
            </label>
            {task.planned_time && <input type="time" name={"time-" + i} aria-label={task.title + "时间"}
              defaultValue={task.planned_time} disabled={!checked} />}
          </div>
        );
      })}
    </fieldset>
  );
}

export function FirstPet({ home, created }: { home: string; created: (id: string) => void }) {
  const [kind, setKind] = useState<UnitType>("individual");
  const [category, choose] = useState("");
  const [name, setName] = useState("");
  const [custom, setCustom] = useState("");
  const { submit, error, clearError, pending } = useSubmit();
  const species = category === "其他" ? custom.trim() || category : category;
  return (
    <section className="pets first-pet" aria-label="添加第一份档案">
      {!category ? <>
        <h2>家里有谁呀？</h2>
        <p>选一个小伙伴，给它安排第一天的照护。</p>
        <div className="first-friends">
          {Object.keys(speciesArt).map((key) => (
            <button type="button" key={key} onClick={() => { choose(key); clearError(); }}>
              <Avatar unit_type="individual" species={key} breed={null} avatar_url={null} />
              <span>{key}</span>
            </button>
          ))}
        </div>
        <div className="first-links">
          <Link transitionTypes={["forward"]} href="/pets/new">填写完整档案</Link>
          <Link transitionTypes={["forward"]} href="/profile">邀请家人一起照护</Link>
        </div>
      </> : (
        <form className="pet-form pet-stack care-page" aria-busy={pending} noValidate onSubmit={(e) => {
          e.preventDefault();
          submit("/api/pets/first", "POST", new FormData(e.currentTarget), (id) => {
            created(id);
            window.scrollTo({ top: 0, behavior: "instant" });
          });
        }}>
          <input type="hidden" name="expected_home" value={home} />
          <input type="hidden" name="category" value={category} />
          <input type="hidden" name="unit_type" value={kind} />
          <div className="pet-row">
            <h2>第一份档案</h2>
            <button type="button" className="first-again" disabled={pending} onClick={() => choose("")}>
              <Avatar unit_type={kind} species={species} breed={null} avatar_url={null} />
              {category}<ChevronDown size={18} />
            </button>
          </div>
          <div className="first-kind" role="group" aria-label="选择档案类型">
            {(Object.keys(unitTypes) as UnitType[]).map((type, i) => (
              <button key={type} type="button" aria-pressed={type === kind} disabled={pending}
                onClick={() => { setKind(type); clearError(); }}>{groups[i]}</button>
            ))}
          </div>
          {category === "其他" && <label className="stacked">物种（选填）
            <input name="species" maxLength={40} placeholder="可以填自己的叫法" value={custom}
              onChange={(e) => setCustom(e.target.value)} readOnly={pending} /></label>}
          <label className="stacked">{kind === "habitat" ? "环境名称" : "叫什么名字？"}
            <input name="name" autoComplete="off" placeholder={names[kind]} value={name}
              onChange={(e) => { setName(e.target.value); clearError(); }} readOnly={pending} required maxLength={50} />
          </label>
          <FirstTasks key={kind + firstPlan(species, kind).map((item) => item.title).join()} kind={kind} species={species} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button className="primary-btn" type="submit" disabled={pending}>
            {pending ? "正在建档…" : <>建档并查看今天<ArrowRight size={22} /></>}
          </button>
          <small>照片、品种和其他资料可以稍后到「档案」里补充。</small>
        </form>
      )}
    </section>
  );
}
