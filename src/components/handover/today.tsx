"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import type { PendingLine, TodaySummary } from "@/lib/handover/summary";
import { Sheet } from "../pets/sheet";
import { Pictogram, taskPicture } from "../pets/pictogram";

type Read = { summary: TodaySummary } | { error: string };
const unavailable = "暂时无法核对交接，请先和家人确认。";

function Pending({ line }: { line: PendingLine }) {
  return <div>
    <strong>{line.time && <time>{line.time}</time>}{line.title}</strong>
    <small>{line.note}</small>
    {line.claim && <small className="hand-preparing">{line.claim}</small>}
  </div>;
}

function Waiting({ title, items }: { title: string; items: PendingLine[] }) {
  if (!items.length) return null;
  return <section className="hand-waiting">
    <h3>{title}</h3>
    {items.map((line, i) => <Pending key={i} line={line} />)}
  </section>;
}

function Recorded({ title, items }: { title: string; items: TodaySummary["family"] }) {
  if (!items.length) return null;
  return <section className="hand-done">
    <h3>{title}</h3>
    <ul>{items.map((line, i) => <li key={i}>{line.time && <time>{line.time}</time>}{line.title}</li>)}</ul>
  </section>;
}

function Details({ summary: s, refresh }: { summary: TodaySummary; refresh: () => void }) {
  const [next, ...later] = s.timed;
  const pending = !!(next || s.flexible.length);
  const done = s.completed > 0;
  return <div className="hand-today">
    <div className="pet-row">
      <div><strong>{s.pet} · {s.caregiver}</strong>
        <small>{s.status} · {s.cutoff} 结束</small>
      </div>
      <button type="button" className="care-edit" onClick={refresh} aria-label="刷新交接"><RefreshCw size={15} />刷新</button>
    </div>
    <section className="hand-next" data-pending={pending}>
      <Pictogram name={next ? taskPicture(next.title, "text") : pending ? "notes" : done ? "check" : "notes"} />
      <div>
        {next ? <><h3>下一件 · 待核对</h3><Pending line={next} /></> :
          <strong>{pending ? s.flexible.length + " 项未定时间，先核对" : done ? "今天的计划都已记录" : "今天没有计划任务"}</strong>}
      </div>
    </section>
    {pending && <small className="hand-caution">没记也可能已经做了，先确认，避免重复。</small>}
    {!!s.changed.length && <p className="hand-changed">已调整或停用 · {s.changed.join("、")}。请和家人核对新安排。</p>}
    <div className="hand-recent">
      <h3>本次托管 · 最近回执</h3>
      <p>{s.recent || "今天还没有有效回执"}</p>
    </div>
    <Waiting title="其他待核对" items={later} />
    <Waiting title="未定时间" items={s.flexible} />
    <Recorded title="家里已完成" items={s.family} />
    <Recorded title="其他托管已记" items={s.other} />
    <Recorded title="本次托管的其他记录" items={s.friend} />
    <small>北京时间 · {s.updated} 核对</small>
    <Link className="pet-btn wide" href="/?view=family" prefetch={false}>查看全家待办<ChevronRight size={18} /></Link>
  </div>;
}

// 只在户主打开这一份交接时核对。断网、切后台或换托管后，晚到的结果不能覆盖当前内容。
export function TodaySheet({ home, grant, close }: { home: string; grant: string; close: () => void }) {
  const [result, show] = useState<Read>();
  const [attempt, retry] = useState(0);
  function refresh() {
    show(undefined);
    retry((n) => n + 1);
  }
  useEffect(() => {
    let timer: number | undefined;
    let current: AbortController | undefined;
    function stop() {
      window.clearTimeout(timer);
      current?.abort();
    }
    function offline() {
      stop();
      show({ error: unavailable });
    }
    async function sync() {
      stop();
      if (document.hidden) return;
      const request = new AbortController();
      current = request;
      let wait = 20000;
      try {
        const response = await fetch("/api/handover/today", { cache: "no-store",
          headers: { "x-pet-home": home, "x-pet-grant": grant },
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) });
        if (request.signal.aborted) return;
        if ([400, 401, 403, 410].includes(response.status)) {
          show({ error: response.status === 410 ? "这份托管已不在今天的交接范围内。" : "请核对账号，只有当前家庭的户主可以查看。" });
          return;
        }
        if (!response.ok) throw new Error();
        const summary: TodaySummary = await response.json();
        if (request.signal.aborted) return;
        wait = summary.recheckAfter;
        show({ summary });
      } catch {
        if (request.signal.aborted) return;
        show({ error: unavailable });
      }
      timer = window.setTimeout(sync, wait);
    }
    function visible() {
      if (document.hidden) { stop(); show(undefined); }
      else void sync();
    }
    void sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stop();
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [home, grant, attempt]);

  return <Sheet title="今日交接" pending={false} close={close}>
    {!result ? <p role="status">正在核对今天的记录…</p> : "error" in result ? <div className="pet-stack">
      <p role="alert" className="form-error">{result.error}</p>
      <button type="button" className="care-edit" onClick={refresh}>重新核对</button>
    </div> : <Details summary={result.summary} refresh={refresh} />}
  </Sheet>;
}
