"use client";

import { useState, type ReactNode } from "react";
import { Clock3, Hand, Undo2 } from "lucide-react";
import { claimLabel, type CareClaim } from "@/lib/care/claims";
import type { CareTemplate } from "@/lib/pets/model";
import { Sheet } from "../pets/sheet";
import { useSubmit } from "../pets/use-submit";

type Props = {
  home: string; user: string; day: string; task: CareTemplate; name: string;
  shared: boolean; lead: boolean; claim?: CareClaim;
  busy: boolean; offline: boolean; record: () => void; children: ReactNode;
};

export function TaskAction({ home, user, day, task, name, shared, lead, claim, busy, offline, record, children }: Props) {
  const { submit, pending, error } = useSubmit();
  const [uncertain, setUncertain] = useState(false);
  const [review, setReview] = useState<"record" | "claim" | null>(null);
  const immediate = (task.field_type ?? "boolean") === "boolean";
  const mark = immediate && task.schedule_cron !== "custom";
  const disabled = busy || pending;
  const releasing = claim?.mine;
  const expired = claim?.preparing === null;
  const status = "claim-" + task.id;

  function change() {
    if (disabled || offline) return;
    const body = new FormData();
    body.set("expected_home", home);
    body.set("expected_user", user);
    body.set("template", task.id);
    body.set("revision", task.revision);
    body.set("day", day);
    body.set("action", releasing ? "release" : "claim");
    if (claim) body.set("previous", claim.claim_id);
    setUncertain(false);
    submit("/api/care/claim", "POST", body, undefined, () => setUncertain(true));
  }

  return (
    <>
      <button type="button" disabled={disabled || (offline && immediate)}
        onClick={() => claim && !claim.mine ? setReview("record") : record()}
        className="care-task" aria-label={(mark ? "完成" : "记录") + name} aria-describedby={claim ? status : undefined}>
        {children}
      </button>
      {shared && <div className="care-claim" data-state={claim ? expired ? "expired" : "active" : "open"}>
        {claim && <span id={status} role="status"><Clock3 size={16} aria-hidden="true" />
          {offline ? "暂时无法核对接手情况" : claimLabel(claim)}
        </span>}
        {(!claim || releasing || expired) && <button type="button" disabled={disabled || offline}
          aria-label={(releasing ? "交回" : "我来做") + name} aria-describedby={claim ? status : undefined}
          onClick={() => expired ? setReview("claim") : change()}>
          {releasing ? <Undo2 size={16} /> : <Hand size={16} />}
          {pending ? "核对中…" : releasing ? "交回" : "我来做"}
        </button>}
        {!claim && lead && <small>最多 10 分钟，做完再记</small>}
      </div>}
      {error && <p className="form-error" role="alert">{uncertain
        ? (releasing ? "未确认交回，请联网后核对。" : "未确认接手，请先和家人核对。") : error}</p>}
      {review && claim && <Sheet title="先和家人确认" pending={pending} close={() => setReview(null)}>
        <div className="pet-stack">
          <strong>{name}</strong>
          <p>{expired ? "接手时间已过，家人可能已经做了。"
            : claim.preparing + "正在准备，请先核对是否已做，避免重复。"}</p>
          <button className="pet-btn wide" type="button" disabled={disabled || (offline && (immediate || review === "claim"))}
            onClick={() => {
              setReview(null);
              if (review === "claim") change();
              else record();
            }}>
            {review === "claim" ? "确认还没做，我来做" : mark ? "确认已经做完，记一笔" : "已核对，继续记录"}
          </button>
          <button type="button" className="care-edit" onClick={() => setReview(null)}>返回照护清单</button>
        </div>
      </Sheet>}
    </>
  );
}
