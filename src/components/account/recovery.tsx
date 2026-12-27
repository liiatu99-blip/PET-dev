"use client";

import { useActionState } from "react";
import Link from "next/link";
import { recoverAccount, type AccountState } from "@/app/account-actions";
import { Field } from "../fields";

export function NewPassword({ pending }: { pending: boolean }) {
  return (
    <>
      <Field name="new_password" label="新密码" type="password" autoComplete="new-password" placeholder="至少 8 个字符"
        required minLength={8} maxLength={128} readOnly={pending} />
      <Field name="repeat" label="再次输入新密码" type="password" autoComplete="new-password"
        required maxLength={128} readOnly={pending} />
    </>
  );
}

export function Recovery() {
  const [state, action, pending] = useActionState<AccountState, FormData>(recoverAccount, {});
  return (
    <section className="form-section recover">
      <h1>{state.sent ? "设置新密码" : "找回密码"}</h1>
      <p className="subtext" role="status">
        {state.sent ? `如果 ${state.email} 已经注册，请查收验证码。` : "填入注册时使用的邮箱，我们会给你发一封验证码邮件。"}
      </p>
      <form action={action} className="entry-form" noValidate aria-busy={pending}>
        {state.sent ? <>
          <input type="hidden" name="email" value={state.email} />
          <Field name="code" label="邮箱验证码" inputMode="numeric" autoComplete="one-time-code"
            maxLength={10} required placeholder="输入邮件里的数字" readOnly={pending} />
          <NewPassword pending={pending} />
        </> : (
          <Field name="email" label="邮箱" type="email" autoComplete="email" placeholder="请输入注册邮箱"
            required maxLength={254} autoCapitalize="none" spellCheck={false} defaultValue={state.email} readOnly={pending} />
        )}
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <button className="primary-btn" name="intent" value={state.sent ? "reset" : "send"} type="submit" disabled={pending}>
          {pending ? "请稍等…" : state.sent ? "重设密码" : "发送验证码"}
        </button>
        {state.sent && <button className="forgot-link" type="submit" name="intent" value="send" disabled={pending}>重新发送</button>}
      </form>
      <div className="auth-switch text-center">
        {state.sent && <a className="text-link mr-4" href="/forgot-password">换个邮箱</a>}
        <Link className="text-link" href="/login">返回登录</Link>
      </div>
    </section>
  );
}
