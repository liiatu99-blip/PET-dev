"use client";

import { useActionState, useState } from "react";
import { ArrowRight } from "lucide-react";
import { createFamily, type FamilyState } from "@/app/actions";
import { joinFamily } from "@/app/family-actions";
import { Field } from "./fields";

function CreateForm() {
  const [state, action, pending] = useActionState<FamilyState, FormData>(createFamily, {});
  return (
    <form action={action} noValidate className="entry-form" aria-busy={pending}>
      <Field name="name" label="家庭名称" type="text" required maxLength={50}
        autoComplete="off" placeholder="例如，年糕一家" defaultValue={state.name} readOnly={pending} />
      <details className="family-channel" open={state.channel ? true : undefined}>
        <summary>有渠道邀请码？</summary>
        <Field name="channel" label="渠道邀请码（选填）" type="text" maxLength={64}
        autoComplete="off" autoCapitalize="none" placeholder="没有可留空"
        defaultValue={state.channel} readOnly={pending} />
      </details>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="primary-btn" type="submit" disabled={pending}>
        {pending ? "正在创建…" : "创建家庭"}
        {!pending && <ArrowRight size={21} aria-hidden="true" />}
      </button>
    </form>
  );
}

function JoinForm() {
  const [state, action, pending] = useActionState(joinFamily, {});
  const [code, setCode] = useState("");
  const [alias, setAlias] = useState("");
  return (
    <form className="entry-form" noValidate action={action} aria-busy={pending}>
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
      <p className="subtext">{joining ? "请户主在「我的」里邀请你。" : "先给小家起个名字，再选宠物和照护安排。"}</p>
      {joining ? <JoinForm /> : <CreateForm />}
      <button type="button" className="join-switch" onClick={() => setJoining(!joining)}>
        {joining ? "返回创建家庭" : "已有家庭邀请码？加入家庭"}
      </button>
    </>
  );
}
