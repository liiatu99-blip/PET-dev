"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, PencilLine, Plus } from "lucide-react";
import { shanghaiTime } from "@/lib/care/plan";
import { ageParts, type Basics } from "@/lib/pets/growth";
import { displayTime, type CareLog } from "@/lib/pets/history";
import { speciesGroup, type UnitType } from "@/lib/pets/model";
import { requestId } from "@/lib/request-id";
import { CalendarInput } from "./calendar-input";
import { Sheet } from "./sheet";
import { useSubmit } from "./use-submit";

function WeightFields({ unit, value }: { unit: string; value?: number }) {
  // 空白时跟随物种推荐单位。一旦写入数字或明确选过单位，切换物种不会改变数值的含义。
  const [chosenUnit, chooseUnit] = useState<string | null>(null);
  const [enteredUnit, setEnteredUnit] = useState<string | null>(null);
  return (
    <div className="weight-fields">
      <label className="stacked">体重
        <input name="weight" inputMode="decimal" autoComplete="off" maxLength={14} defaultValue={value}
          onChange={(e) => setEnteredUnit(e.target.value ? enteredUnit ?? unit : null)}
          placeholder={value === undefined ? "例如 4.2" : undefined} />
      </label>
      <label className="stacked">单位
        <select name="weight_unit" value={chosenUnit ?? enteredUnit ?? unit} onChange={(e) => chooseUnit(e.target.value)}>
          <option value="千克">千克</option><option value="克">克</option>
        </select>
      </label>
    </div>
  );
}

export function PetBasics({ type, species, profile, today }: {
  type: UnitType; species: string; profile?: Basics & { id: string }; today: string;
}) {
  const [estimate, setEstimate] = useState(!!profile?.estimated_birth);
  const age = profile?.birth_date && profile.estimated_birth ? ageParts(profile.birth_date, today) : null;
  const [birthday, setBirthday] = useState(profile?.estimated_birth ? "" : profile?.birth_date ?? "");
  const [years, setYears] = useState(String(age?.years ?? ""));
  const [months, setMonths] = useState(String(age?.months ?? ""));
  const originalAge = age && years === String(age.years) && months === String(age.months);
  const big = ["犬", "猫", "兔子"].includes(speciesGroup(species));
  const habitat = type === "habitat";
  return (
    <details className="basic-info" open={!!profile && !!(profile.birth_date || profile.arrived_on ||
        profile.sex || profile.neutered !== null || profile.group_size)}>
      <summary>
        <Image alt="" width={38} height={38} src="/friends/sprout.webp" unoptimized />
        <span><strong>{habitat ? "使用信息" : "基本信息"}<small>选填</small></strong>
          <small>{habitat ? "启用日期" : type === "group" ? "群体数量、到家日" :
            profile ? "年龄、性别、绝育、到家日" : "年龄、体重、性别、到家日"}</small>
        </span>
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <div className="pet-stack">
        {type === "individual" && <>
          <div className="age-switch" role="group" aria-label="填写年龄的方式">
            <button type="button" aria-pressed={!estimate} onClick={() => setEstimate(false)}>知道生日</button>
            <button type="button" aria-pressed={estimate} onClick={() => setEstimate(true)}>估计年龄</button>
          </div>
          <input name="age_mode" value={estimate ? "estimate" : "birthday"} type="hidden" />
          {estimate ? <>
            <div className="care-dates">
              <label className="stacked">岁数<input inputMode="numeric" name="age_years" maxLength={3}
                value={years} onChange={(e) => setYears(e.target.value)} placeholder="0" /></label>
              <label className="stacked">月数<input inputMode="numeric" name="age_months" maxLength={2}
                value={months} onChange={(e) => setMonths(e.target.value)} placeholder="0 到 11" /></label>
            </div>
            {originalAge && <input type="hidden" name="birth_date" value={profile!.birth_date!} />}
            <small>按今天的年龄估算，以后会自动长大。</small>
          </> : (
            <label className="stacked">出生日期
              <CalendarInput name="birth_date" max={today}
                value={birthday} onChange={setBirthday} />
            </label>
          )}
          <div className="care-dates">
            <label className="stacked">性别
              <select name="sex" defaultValue={profile?.sex ?? ""}>
                <option value="">暂不填写</option><option value="male">公</option><option value="female">母</option>
              </select>
            </label>
            <label className="stacked">绝育情况
              <select name="neutered" defaultValue={String(profile?.neutered ?? "")}>
                <option value="">暂不填写</option><option value="true">已绝育</option><option value="false">未绝育</option>
              </select>
            </label>
          </div>
          {!profile ? <WeightFields unit={big ? "千克" : "克"} /> :
            <small>体重单独保存。回到<Link href={`/pets/${profile.id}`}>档案详情</Link>可随时称重、查看变化。</small>}
        </>}
        {type === "group" && <label className="stacked">群体数量
          <input name="group_size" inputMode="numeric" maxLength={8} defaultValue={profile?.group_size ?? ""}
            placeholder="例如 12" />
        </label>}
        <label className="stacked">{habitat ? "启用日期" : "到家日期"}
          <CalendarInput name="arrived_on" max={today} value={profile?.arrived_on ?? ""} />
        </label>
        <small>只保存在家庭档案，不写入名片或托管说明。</small>
      </div>
    </details>
  );
}

export function Weigh({ id, name, unit, log }: { id: string; name: string; unit: string; log?: CareLog }) {
  const [mode, setMode] = useState<"add" | "correct" | "undo" | null>(null);
  const [past, setPast] = useState(false);
  const [now, setNow] = useState("");
  const { pending, submit, error, clearError } = useSubmit();
  const last = useRef<{ key: string; request: string } | null>(null);
  const undo = mode === "undo";
  function open() {
    const { day, time } = shanghaiTime(new Date());
    setNow(day + "T" + time);
    setPast(false);
    setMode(log ? "correct" : "add");
    clearError();
  }
  function close() {
    setMode(null);
    last.current = null;
  }
  return (
    <>
      <button className={log ? "care-edit" : "weigh-btn"} type="button" onClick={open}
        aria-label={log ? "更正或撤销体重" : "记录体重"}>
        {log ? <PencilLine size={16} /> : <Plus size={17} />}{log ? "更正" : "记体重"}
      </button>
      {mode && <Sheet title={undo ? "撤销这次称重？" : log ? "更正体重" : "记录体重"} pending={pending} close={close}>
        <form noValidate className="pet-form" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          data.set("action", mode);
          if (log) data.set("original", log.id);
          const key = JSON.stringify([...data.entries()]);
          if (last.current?.key !== key) last.current = { key, request: requestId() };
          data.set("request", last.current.request);
          submit(`/api/pets/${id}/weight`, "POST", data, close);
        }}>
          <fieldset disabled={pending} className="pet-stack">
            <div className="care-subject"><Image alt="" width={57} height={54} src="/friends/weight.webp" unoptimized />
              <div><strong>{name}</strong>
                {log && <small className="block">{displayTime(log.created_at)} · {log.value_number} {log.unit_label}</small>}
              </div>
            </div>
            {undo ? <p>原记录会保留，最新体重和趋势将重新计算。</p> :
              <WeightFields unit={unit} value={log?.value_number ?? undefined} />}
            {!log && <>
              <button type="button" className="measure-time" aria-expanded={past} onClick={() => setPast(!past)}>
                {past ? "改用当前时间" : "补记之前的体重"}<ChevronDown size={17} />
              </button>
              {past && <label className="stacked">称重时间（北京时间）
                <CalendarInput withTime name="measured_at" value={now} max={now} required />
                <input type="hidden" name="backdate" value="true" />
              </label>}
            </>}
            {error && <p role="alert" className="form-error">{error}</p>}
            <button type="submit" className="pet-btn wide">
              {pending ? "正在保存…" : undo ? "确认撤销" : log ? "保存更正" : "保存体重"}
            </button>
            {log && (undo ? <button className="care-cancel" type="button" onClick={close}>取消</button>
              : <button className="care-danger" type="button" onClick={() => setMode("undo")}>撤销这条记录</button>)}
          </fieldset>
        </form>
      </Sheet>}
    </>
  );
}
