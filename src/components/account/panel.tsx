"use client";

import Image from "next/image";
import { useActionState, useState, useTransition } from "react";
import { ChevronRight, Download, KeyRound, UserRoundMinus } from "lucide-react";
import { closeAccount, updatePassword, type AccountState } from "@/app/account-actions";
import { Sheet } from "../pets/sheet";
import { Field } from "../fields";
import { NewPassword } from "./recovery";

type Props = {
  home?: { id: string; name: string };
  email?: string;
  userId: string;
  owner: boolean;
  others: { user_id: string; display_name: string | null }[];
};

const sections = {
  password: { label: "修改密码", icon: KeyRound, detail: "更换登录密码，重新登录" },
  export: { label: "导出数据", icon: Download, detail: "下载一份可以自己保存的副本" },
  close: { label: "注销账号", icon: UserRoundMinus, detail: "先查看对家人和档案的影响" },
};

type Section = keyof typeof sections;
type Dismiss = { dismiss: () => void };

function Password({ pending }: { pending: boolean }) {
  return <Field name="password" label="当前密码" type="password" required maxLength={1024} autoComplete="current-password" readOnly={pending} />;
}

function DownloadData({ home, owner, dismiss }: Pick<Props, "home" | "owner"> & Dismiss) {
  const [notice, setNotice] = useState("");
  const [issue, setIssue] = useState("");
  const [pending, start] = useTransition();
  return (
    <Sheet title="导出数据" close={dismiss} pending={pending}>
      <form className="account-form" aria-busy={pending} noValidate onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        setIssue(""); setNotice("");
        start(async () => {
          try {
            const response = await fetch("/api/account/export", {
              method: "POST", body: data, cache: "no-store", signal: AbortSignal.timeout(60000),
            });
            if (!response.ok) {
              setIssue((await response.json()).error || "暂时无法下载，请稍后再试。");
              return;
            }
            const file = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = file;
            link.download = response.headers.get("Content-Disposition")?.match(/PET-[0-9-]+\.json/)?.[0] ?? "PET.json";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(file), 60000);
            setNotice("已发起下载。请在浏览器的下载列表或文件中查看。");
          } catch {
            setIssue("连接中断，请检查网络后重新下载。");
          } finally {
            form.reset();
          }
        });
      }}>
        <p>{!home ? "你还没有加入家庭，这份文件只包含账号邮箱。" : owner
          ? "副本包含邮箱、家庭档案、照片、病历、模板、照护与迁移记录、补货单和托管信息。请妥善保存，不要公开分享。"
          : "副本包含邮箱、你在当前家庭的称呼，以及你亲自记录的照护。完整家庭资料由户主导出。"}</p>
        <Password pending={pending} />
        {issue && <p role="alert" className="form-error">{issue}</p>}
        {notice && <p role="status" className="auth-success">{notice}</p>}
        <button className="primary-btn" type="submit" disabled={pending}>{pending ? "准备文件中…" : "下载数据文件"}</button>
        <small>文件采用 JSON 格式，可用文本编辑器打开。</small>
      </form>
    </Sheet>
  );
}

function Update({ dismiss }: Dismiss) {
  const [state, action, pending] = useActionState<AccountState, FormData>(updatePassword, {});
  return (
    <Sheet title="修改密码" close={dismiss} pending={pending}>
      <form className="account-form" aria-busy={pending} action={action} noValidate>
        <p>修改后请用新密码重新登录。</p>
        <Password pending={pending} />
        <NewPassword pending={pending} />
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <button className="primary-btn" type="submit" disabled={pending}>{pending ? "正在保存…" : "保存新密码"}</button>
      </form>
    </Sheet>
  );
}

function Close({ home, owner, others, userId, dismiss }: Props & Dismiss) {
  const [state, action, pending] = useActionState<AccountState, FormData>(closeAccount, {});
  const effect = !home ? "empty" : !owner ? "member" : others.length ? "transfer" : "solo";
  const phrase = effect === "solo" ? "注销并删除家庭" : "确认注销";
  const consequences = {
    empty: "你的登录账号会被永久删除。",
    member: "你将退出家庭并永久删除账号。家人仍可查看原有的档案与记录。",
    solo: "你是家里唯一的成员。注销会同时永久删除整个家庭的档案、照片、病历、照护记录和托管授权。",
    transfer: "你将永久删除账号。家庭资料会保留，新户主可以接手管理。已有的家庭邀请和未结束的托管将失效。",
  };
  return (
    <Sheet title="注销账号" close={dismiss} pending={pending}>
      <form className="account-form" aria-busy={pending} action={action} noValidate>
        <input type="hidden" name="shown_user" value={userId} />
        <input type="hidden" name="effect" value={effect} />
        <input type="hidden" name="home" value={home?.id ?? ""} />
        <p className="account-impact">{home && <strong>「{home.name}」</strong>}{consequences[effect]}</p>
        <p>保留的历史记录中，你的署名将变为“已注销家人”。注销无法撤回，需要副本请先导出。</p>
        {effect === "transfer" && <label className="stacked">接任户主
          <select name="successor" required defaultValue="" disabled={pending}>
            <option disabled value="">选择一位家人</option>
            {others.map((item, i) => <option key={item.user_id} value={item.user_id}>{item.display_name || "家人 " + (i + 1)}</option>)}
          </select>
        </label>}
        <Password pending={pending} />
        <Field name="confirmation" label={`输入“${phrase}”以确认`} autoComplete="off" required readOnly={pending} />
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <button className="account-delete" type="submit" disabled={pending}>{pending ? "正在注销…" : "永久注销账号"}</button>
        <button type="button" className="account-cancel" onClick={dismiss} disabled={pending}>取消，保留账号</button>
      </form>
    </Sheet>
  );
}

export function AccountPanel(props: Props) {
  const [section, open] = useState<Section>();
  const dismiss = () => open(undefined);
  return (
    <>
      <div className="account-pair">
        <Image src="/friends/mail.webp" alt="" width={90} height={78} unoptimized />
        <div><strong>{props.home?.name || "我的账号"}</strong><p>{props.email}</p></div>
      </div>
      {(Object.keys(sections) as Section[]).map((key) => {
        const { icon: Icon, label, detail } = sections[key];
        return <button className="account-choice" aria-label={label} type="button" key={key} onClick={() => open(key)}>
          <Icon size={22} strokeWidth={2.3} aria-hidden="true" />
          <span>{label}<small>{detail}</small></span><ChevronRight size={20} />
        </button>;
      })}
      {section === "password" && <Update dismiss={dismiss} />}
      {section === "export" && <DownloadData {...props} dismiss={dismiss} />}
      {section === "close" && <Close {...props} dismiss={dismiss} />}
    </>
  );
}
