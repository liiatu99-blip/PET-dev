"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Checklist } from "./checklist";
import { RefreshCw } from "lucide-react";
import type { HandTask, Session } from "@/lib/handover/model";
import { displayTime } from "@/lib/pets/history";
import { Brand, Scene } from "../brand";
import { requestId } from "@/lib/request-id";
import { ValueField } from "../care/record";
import { Pictogram, taskPicture } from "../pets/pictogram";
import { Sheet } from "../pets/sheet";
import { Ended } from "./ended";

type Edit = { id: string; day: string };
type Write = { action: "accept" } | { action: "record"; task: string; day: string; value: string };

export function Caregiver({ initial, scope }: { initial: Session; scope: string }) {
  const [session, setSession] = useState<Session | null>(initial);
  const [pending, setPending] = useState(false);
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const retry = useRef<{ body: string; id: string } | null>(null);
  const writing = useRef(false);
  const latest = useRef(0);
  const until = session?.expires;
  const accepted = session?.accepted;

  const sync = useCallback(async function synchronize(write?: Write, manual = false) {
    if (writing.current) return;
    const sequence = ++latest.current;
    let body: FormData | undefined;
    if (write) {
      writing.current = true;
      setPending(true);
      body = new FormData();
      for (const [key, value] of Object.entries(write)) body.set(key, value);
      if (write.action === "record") {
        const key = JSON.stringify(write);
        if (retry.current?.body !== key) retry.current = { body: key, id: requestId() };
        body.set("request", retry.current.id);
      }
    }
    if (write || (manual && !retry.current)) setError("");
    if (write || manual) setNotice("");
    try {
      const res = await fetch(`/handover/session/${scope}/action`, {
        method: body ? "POST" : "GET", body, cache: "no-store", signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (sequence !== latest.current) return;
      if (res.status === 410) { setSession(null); return; }
      if (!res.ok) {
        if (!write) {
          setReadError(data.error || "暂时无法同步，请稍后再试。");
          return;
        }
        setError(data.error || "暂时无法同步，请稍后再试。");
        if (res.status === 409 || res.status === 403) {
          retry.current = null;
          setEdit(null);
          writing.current = false;
          void synchronize();
        }
        return;
      }
      const next: Session = data;
      setSession(next);
      // 最新清单能证明连接已恢复，不能证明上次写入由谁完成。
      setReadError("");
      if (write) {
        retry.current = null;
        setEdit(null);
        if (write.action === "record") setNotice("记好了，主人可以看到这次记录。");
      } else if (manual && !retry.current) setNotice("已更新照护清单。");
    } catch {
      if (sequence !== latest.current) return;
      if (write) setError("暂时无法确认提交结果，请重试。相同内容不会重复记。");
      else setReadError("暂时连不上，请刷新确认进度。");
    } finally {
      if (write) { writing.current = false; setPending(false); }
    }
  }, [scope]);

  useEffect(() => {
    if (!until) return;
    function expire() {
      latest.current++;
      setSession(null);
    }
    const expires = Date.parse(until);
    let alarm: number;
    function checkTime() {
      const remaining = expires - Date.now();
      if (remaining <= 0) expire();
      else alarm = window.setTimeout(checkTime, Math.min(remaining, 2_000_000_000));
    }
    checkTime();
    const refresh = () => {
      if (Date.now() >= expires) expire();
      else if (!document.hidden) void sync();
    };
    const timer = window.setInterval(refresh, accepted ? 20000 : 60000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(alarm);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [accepted, until, sync]);

  if (!session) return <Ended />;
  const deadline = <p className="hand-deadline">有效至 {displayTime(session.expires)}（北京时间）</p>;
  const problem = <>
    {readError && <p className="form-error" role="alert">{readError}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
  if (!session.accepted) return (
    <div className="hand-intro">
      <Brand />
      <Scene name="family" />
      <h1 className="hand-greeting">{session.caregiver}，请帮忙照看</h1>
      {deadline}
      <p>接收后即可查看叮嘱、填写照护记录。<br />这份托管只能在接收它的浏览器使用。</p>
      {problem}
      <button type="button" className="pet-btn wide" disabled={pending} onClick={() => sync({ action: "accept" })}>
        {pending ? "正在接收…" : "接收托管"}
      </button>
      <small>如果这份邀请不是给你的，请直接关闭。</small>
    </div>
  );

  const { day, tasks } = session;
  const selected = edit?.day === day ? tasks.find((task) =>
    edit.id === task.id && (task.cycle === "custom" || !task.done)) : null;
  const close = () => { setError(""); setEdit(null); };
  const choose = (task: HandTask) => {
    setError("");
    setNotice("");
    if (task.type === "boolean" && task.cycle !== "custom") {
      void sync({ action: "record", task: task.id, day, value: "" });
    } else setEdit({ id: task.id, day });
  };
  return (
    <>
      <div className="pet-row hand-top">
        <Brand />
        <button className="care-edit" type="button" disabled={pending} onClick={() => sync(undefined, true)}>
          <RefreshCw size={16} />刷新进度
        </button>
      </div>
      <Checklist session={session} choose={choose} pending={pending}>
        {!selected && problem}
        {notice && <p role="status" className="hand-saved">{notice}</p>}
        {edit && !selected && <p className="care-caption">安排已变化，请重新选择任务。</p>}
      </Checklist>
      <p className="hand-foot">仅能记录今天的照护。需要修改时，请联系主人。</p>
      {selected && <Sheet title="记一笔" close={close} pending={pending}>
        <form className="pet-form" noValidate onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("value");
          void sync({ action: "record", task: selected.id, day, value: String(value ?? "").trim() });
        }}>
          <fieldset className="pet-stack" disabled={pending}>
            <div className="care-subject"><Pictogram name={taskPicture(selected.title, selected.type)} />
              <strong>{session.pet} · {selected.title}</strong></div>
            <ValueField kind={selected.type} unit={selected.unit} />
            {problem}
            <button type="submit" className="pet-btn wide">{pending ? "正在保存…" : "保存记录"}</button>
          </fieldset>
        </form>
      </Sheet>}
    </>
  );
}
