"use client";

import { useActionState, useState } from "react";
import { ArrowRight, HousePlus, UsersRound } from "lucide-react";
import { createFamily, type FamilyState } from "@/app/actions";
import { joinFamily } from "@/app/family-actions";
import { Field } from "./fields";

type Switch = { choose: (joining: boolean) => void };

function FamilyPaths({ joining, pending, choose }: Switch & { joining: boolean; pending: boolean }) {
  return (
    <div className="family-paths" role="group" aria-label="家庭入口">
      <button type="button" aria-pressed={!joining} disabled={pending} onClick={() => choose(false)}>
        <HousePlus size={19} aria-hidden="true" />新建家庭
      </button>
      <button type="button" aria-pressed={joining} disabled={pending} onClick={() => choose(true)}>
        <UsersRound size={19} aria-hidden="true" />加入家庭
      </button>
    </div>
  );
}

function CreateForm({ choose }: Switch) {
  const [state, action, pending] = useActionState<FamilyState, FormData>(createFamily, {});
  return (
    <form action={action} noValidate className="entry-form" aria-busy={pending}>
      <FamilyPaths joining={false} pending={pending} choose={choose} />
      <Field name="name" label="家庭名称" type="text" required maxLength={50}
        autoComplete="off" placeholder="例如，年糕一家" defaultValue={state.name} readOnly={pending} />
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="primary-btn" type="submit" disabled={pending}>
        {pending ? "正在创建…" : "创建家庭"}
        {!pending && <ArrowRight size={21} aria-hidden="true" />}
      </button>
    </form>
  );
}

function JoinForm({ choose }: Switch) {
  const [state, action, pending] = useActionState(joinFamily, {});
  const [code, setCode] = useState("");
  const [alias, setAlias] = useState("");
  return (
    <form className="entry-form" noValidate action={action} aria-busy={pending}>
      <FamilyPaths joining pending={pending} choose={choose} />
      {state.invite ? <>
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="invite" value={state.invite} />
        <p className="join-preview">确认加入「<strong>{state.family}</strong>」？加入后可查看家庭档案、病历及照护记录，家人会看到你的称呼。</p>
        <Field name="alias" label="家人怎么称呼你" maxLength={16} required placeholder="例如，小夏"
          autoComplete="off" value={alias} onChange={(e) => setAlias(e.target.value)} readOnly={pending} />
      </> : (
        <Field name="code" label="家庭邀请码" required placeholder="粘贴户主发来的 24 位邀请码" maxLength={40}
          autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} readOnly={pending} />
      )}
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="primary-btn" type="submit" disabled={pending}>
        {pending ? "正在核对…" : state.invite ? "确认加入家庭" : "查看邀请"}
      </button>
    </form>
  );
}

export function FamilyForm() {
  const [joining, setJoining] = useState(false);
  return (
    <>
      <h1>{joining ? "加入家庭" : "创建家庭"}</h1>
      <p className="subtext">{joining ? "请粘贴户主发来的家庭邀请码。" : "有邀请码？请选择「加入家庭」。"}</p>
      {joining ? <JoinForm choose={setJoining} /> : <CreateForm choose={setJoining} />}
    </>
  );
}
