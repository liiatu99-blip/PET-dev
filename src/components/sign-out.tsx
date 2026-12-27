"use client";

import { useActionState } from "react";
import { signOut } from "@/app/actions";

export function SignOut() {
  const [error, action, pending] = useActionState(signOut, "");
  return (
    <form action={action} className="text-right">
      <button className="text-link min-h-11" type="submit" disabled={pending}>
        {pending ? "正在退出…" : "退出登录"}
      </button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </form>
  );
}
