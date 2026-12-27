"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { authenticate, type AuthState } from "@/app/actions";
import { Field } from "./fields";

export function AuthForm({ mode, notice, success }: { mode: "login" | "register"; notice?: string; success?: string }) {
  const login = mode === "login";
  const [visible, setVisible] = useState(false);
  const [state, action, pending] = useActionState<AuthState, FormData>(
    authenticate.bind(null, mode),
    { error: notice },
  );

  if (state.sent) {
    return (
      <section className="form-section" role="status">
        <h1>请查收确认邮件</h1>
        <p className="subtext break-words">
          请打开 {state.email} 的确认邮件，点击链接完成注册。已经确认过邮箱的用户可以直接登录。
        </p>
        <Link href="/login" className="primary-btn mt-8">返回登录</Link>
      </section>
    );
  }

  return (
    <section className="form-section">
      <h1>{login ? "欢迎回来" : "创建账号"}</h1>
      {success && !state.error && <p className="auth-success" role="status">{success}</p>}
      <form action={action} noValidate className="entry-form" aria-busy={pending}>
        <Field name="email" label="邮箱" type="email" inputMode="email"
          autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254}
          placeholder="请输入邮箱地址" defaultValue={state.email} readOnly={pending} />
        <Field name="password" label="密码"
          type={visible ? "text" : "password"} required
          autoComplete={login ? "current-password" : "new-password"}
          placeholder={login ? "请输入密码" : "至少 6 个字符"} readOnly={pending}>
          <button type="button" onClick={() => setVisible(!visible)}
            aria-label={visible ? "隐藏密码" : "显示密码"} aria-pressed={visible}
            className="eye grid size-11 shrink-0 place-items-center">
            {visible ? <EyeOff size={21} /> : <Eye size={21} />}
          </button>
        </Field>
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <button className="primary-btn" disabled={pending} type="submit">
          {pending ? (login ? "正在登录…" : "正在注册…") : (login ? "登录" : "注册")}
        </button>
      </form>
      {login && <Link className="forgot-link" href="/forgot-password">忘记密码？</Link>}
      <p className="auth-switch text-center">
        {login ? "还没有账号？" : "已有账号？"}{" "}
        <Link className="text-link" href={login ? "/register" : "/login"}>
          {login ? "立即注册" : "立即登录"}
        </Link>
      </p>
    </section>
  );
}
