"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Copy, Plus } from "lucide-react";
import type { TableRow } from "@/types/database";
import { displayTime } from "@/lib/pets/history";
import { updateFamily, type FamilyResult } from "@/app/family-actions";
import { Sheet } from "./pets/sheet";

type Member = Pick<TableRow<"household_members">, "user_id" | "display_name" | "role">;
type Operation = { action: "issue" } | { action: "revoke"; expected: string } | { action: "rename" | "remove"; person: Member };
type Props = {
  home: string; user: string; members: Member[]; invitation: { invite_id: string; expires_at: string } | null;
};

function label(person: Member) {
  return person.display_name ?? (person.role === "owner" ? "户主" : "家人");
}

export function FamilyMembers({ home, user, members, invitation }: Props) {
  const [mode, setMode] = useState<Operation | null>(null);
  const [result, setResult] = useState<FamilyResult>({});
  const [copy, setCopy] = useState("");
  const [pending, run] = useTransition();
  const router = useRouter();
  const self = members.find((m) => m.user_id === user);
  const owner = self?.role === "owner";
  useEffect(() => {
    function sync() {
      if (!document.hidden) router.refresh();
    }
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [router]);
  const me = mode && "person" in mode && mode.person.user_id === user;

  function change(next: Operation | null) {
    setMode(next);
    setCopy("");
    setResult({});
  }

  async function copyInvitation(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopy("已复制");
    } catch {
      setCopy("请长按上面的邀请码复制");
    }
  }

  return (
    <section className="family-members pets">
      <div className="pet-row">
        <h2>一起照护的人</h2>
        {owner && !invitation && <button type="button" className="pet-btn" onClick={() => change({ action: "issue" })}>
          <Plus size={17} />邀请家人
        </button>}
      </div>
      {owner && invitation && <div className="family-outstanding">
        <span>有一份邀请待使用<small>{displayTime(invitation.expires_at)} 到期</small></span>
        <button type="button" onClick={() => change({ action: "revoke", expected: invitation.invite_id })}>撤销邀请</button>
      </div>}
      <ul>
        {members.map((person) => (
          <li key={person.user_id}>
            <Image src={person.role === "owner" ? "/friends/house.webp" : "/friends/member.webp"}
              width={38} height={38} alt="" unoptimized />
            <div><strong>{label(person)}</strong>
              <small>{person.role === "owner" ? "户主" : "家庭成员"}{person.user_id === user && " · 我"}</small>
            </div>
            {person.user_id === user && <button type="button" onClick={() => change({ action: "rename", person })}>
              改称呼
            </button>}
            {owner && person.role === "member" && <button type="button" aria-label={"移除" + label(person)}
              onClick={() => change({ action: "remove", person })}>移除</button>}
          </li>
        ))}
      </ul>
      {self?.role === "member" &&
        <button type="button" className="care-danger" onClick={() => change({ action: "remove", person: self })}>
          退出家庭
        </button>}
      {mode && <Sheet title={result.code ? "家庭邀请码" : mode.action === "rename" ? "修改我的称呼"
        : mode.action === "remove" ? (me ? "退出家庭？" : "移除家庭成员？")
        : mode.action === "issue" ? "邀请家人" : "撤销这份邀请？"}
        pending={pending} close={() => change(null)}>
        {result.code ? <div className="family-code">
          <p>请让家人用尚未建家的账号登录，选择「加入家庭」。</p>
          <output aria-label="家庭邀请码">{result.code}</output>
          <small>仅显示这一次，{displayTime(result.until!)} 前限用一次。如需重新生成，请先撤销旧邀请。</small>
          <button className="pet-btn wide" type="button" onClick={() => copyInvitation(result.code!)}>
            <Copy size={18} />{copy || "复制邀请码"}
          </button>
        </div> : (
          <form className="pet-form" noValidate onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            data.set("action", mode.action);
            data.set("home", home);
            data.set("id", "person" in mode ? mode.person.user_id : mode.action === "revoke" ? mode.expected : "");
            run(async () => {
              try {
                const reply = await updateFamily(data);
                if (reply.error || reply.code) setResult(reply);
                else if (me && mode.action === "remove") router.replace("/onboarding");
                else change(null);
              } catch {
                setResult({ error: "暂时无法确认结果，请联网后刷新。" });
              }
            });
          }}>
            <fieldset disabled={pending} className="pet-stack">
              {mode.action === "rename" && <label className="stacked">家人怎么称呼你
                <input name="alias" required maxLength={16} placeholder="如，小夏" defaultValue={mode.person.display_name ?? ""} />
                <small>只影响今后的记录，过去的署名会保留。</small>
              </label>}
              {mode.action === "issue" && <p>新成员可以查看和编辑全家的档案，包括病历与照护记录。请只把邀请码交给信任的家人。邀请码 24 小时内限用一次。</p>}
              {mode.action === "revoke" && <p>撤销后，家人将无法再用这个邀请码加入。</p>}
              {mode.action === "remove" && <p>{me ? "退出后，你" : `移除后，${label(mode.person)}`}将无法继续查看家庭资料。过去的照护记录仍会保留。</p>}
              {result.error && <p className="form-error" role="alert">{result.error}</p>}
              <button className="pet-btn wide" type="submit">
                {pending ? "正在处理…" : mode.action === "issue" ? "生成家庭邀请码"
                  : mode.action === "revoke" ? "确认撤销邀请" : mode.action === "rename" ? "保存称呼"
                  : me ? "确认退出家庭" : "确认移除"}
              </button>
            </fieldset>
          </form>
        )}
      </Sheet>}
    </section>
  );
}
