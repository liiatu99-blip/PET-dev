"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, NotebookText, Plus, RefreshCw } from "lucide-react";
import { readEnded, readReceipts, updateHandover } from "@/app/handover-actions";
import { grantState, hasToday, type Grant, type HandLog, type HandPet } from "@/lib/handover/model";
import { displayTime } from "@/lib/pets/history";
import type { CareTemplate } from "@/lib/pets/model";
import { Avatar } from "../pets/summary";
import { Sheet } from "../pets/sheet";
import { Issue, ShareLink } from "./issue";
import { TodaySheet } from "./today";

type Selection = { grant: Grant; log?: HandLog };
type WithReceipts = Grant & { entries: HandLog[]; valid: { count: number }[]; total: { count: number }[] };
type OwnerProps = {
  units: HandPet[]; tasks: CareTemplate[]; initial?: string; grants: WithReceipts[]; endedCount: number; pageSize: number;
  home: string; now: number;
};

// 只保留正在看的页。定时刷新生效托管时，已展开的历史不重复下载。
function useHandPage<T>(open: boolean, version: number, load: (page: number) => Promise<T>, first?: T) {
  const [page, show] = useState(0);
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data: T | null }>();
  const key = [page, version, attempt].join(":");
  const read = useEffectEvent(load);
  const remote = open && !(page === 0 && first);
  useEffect(() => {
    if (!remote) return;
    let active = true;
    read(page).then(
      (data) => { if (active) setLoaded({ key, data }); },
      () => { if (active) setLoaded({ key, data: null }); },
    );
    return () => { active = false; };
  }, [remote, key, page]);
  const data = !remote ? first : loaded?.key === key ? loaded.data : undefined;
  const status = data === null
    ? <button type="button" className="care-edit" onClick={() => retry(attempt + 1)}>读取失败，点击重试</button>
    : <small role="status">正在读取…</small>;
  function pages(name: string, count: number, size: number) {
    return count > size && <div className="pet-row">
      {page > 0 && <button type="button" className="care-edit" onClick={() => show(page - 1)}>较新{name}</button>}
      {(page + 1) * size < count && <button type="button" className="care-edit" onClick={() => show(page + 1)}>更早{name}</button>}
    </div>;
  }
  return { data, status, pages };
}

function valueOf(log: HandLog) {
  return log.value_number === null ? log.value_text ?? "已完成" : [log.value_number, log.unit_label].join(" ");
}

function Receipt({ home, grant, now, ask, breed, versions, refresh, pageSize, openToday }: {
  home: string; grant: Grant | WithReceipts; breed: string | null; versions: Map<string, string>; now: number;
  ask: (selection: Selection) => void; refresh: number; pageSize: number;
  openToday: (grant: string) => void;
}) {
  const status = grantState(grant, now);
  const ended = status === "已到期" || status === "已撤销";
  const [expanded, setExpanded] = useState(!ended);
  const first = "entries" in grant ? grant : undefined;
  const { data, status: loading, pages } = useHandPage(expanded, refresh,
    (page) => readReceipts(home, grant.id, page), first);
  const changed = ended ? [] : grant.template_titles?.filter((_, index) =>
    versions.get(grant.allowed_template_ids[index]) !== grant.template_revisions?.[index]) ?? [];
  return (
    <article className="hand-receipt">
      <div className="hand-pet">
        <Avatar species={grant.species ?? "其他"} unit_type={grant.unit_type ?? "individual"} breed={breed} avatar_url={null} />
        <div><h2>{grant.pet_name}</h2><p>{grant.caregiver_name} · {status}</p></div>
        {!ended && <button className="care-danger" type="button" onClick={() => ask({ grant })}>撤销托管</button>}
      </div>
      <p>{grant.template_titles?.join("、")}</p>
      {!!changed.length && <p className="hand-changed">{changed.join("、")}已调整，朋友无法再填写。需要时请重新授权。</p>}
      <small>{grant.revoked_at ? "撤销于 " + displayTime(grant.revoked_at) : "有效至 " + displayTime(grant.expires_at)}</small>
      {hasToday(grant, now) && <button type="button" className="hand-open-today" onClick={() => openToday(grant.id)}>
        <NotebookText size={18} aria-hidden="true" />查看今日交接<ChevronRight size={17} aria-hidden="true" />
      </button>}
      {grant.instructions && <details className="hand-note">
        <summary>给朋友的叮嘱<ChevronDown size={16} /></summary><p>{grant.instructions}</p>
      </details>}
      {ended || first?.entries.length ? <details open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)} className="hand-records">
        <summary>照护回执{data && ` · ${data.valid[0]?.count ?? 0} 条有效记录`}<ChevronDown size={17} /></summary>
        {expanded && (!data ? loading : <>
          {!data.entries.length && <p className="hand-foot">尚无照护记录</p>}
          <ol>{data.entries.map((log) => (
            <li key={log.id} data-void={!!log.voided_at}>
              <div><strong>{log.template_title} · {valueOf(log)}</strong><small>
                {displayTime(log.created_at)}{log.voided_at ? " · 户主已撤销" : ""}
              </small></div>
              {!log.voided_at && <button type="button" className="care-edit" onClick={() => ask({ grant, log })}>撤销记录</button>}
            </li>
          ))}</ol>
          {pages("回执", data.total[0]?.count ?? 0, pageSize)}
        </>)}
      </details> : <p className="hand-foot">{status === "待接收" ? "等待朋友接收链接" : "尚无照护记录"}</p>}
    </article>
  );
}

export function Handovers({ home, units, tasks, grants, endedCount, pageSize, initial, now }: OwnerProps) {
  const router = useRouter();
  const hasGrants = !!(grants.length || endedCount);
  const [editing, setEditing] = useState(!!initial || !hasGrants);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<Selection | null>(null);
  const [today, openToday] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [expanded, setExpanded] = useState(false);
  const [refresh, refreshHistory] = useState(0);
  const past = useHandPage(expanded && !editing, endedCount, (page) => readEnded(home, page));
  const versions = new Map(tasks.map((task) => [task.id, task.revision]));
  const live = !!grants.length && !editing && !url && !confirm && !pending && !today;
  useEffect(() => {
    if (!live) return;
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [live, router]);

  function send(data: FormData) {
    if (pending) return;
    setError("");
    data.set("home", home);
    start(async () => {
      try {
        const result = await updateHandover(data);
        if ("error" in result) { setError(result.error); return; }
        if (result.token) setUrl(new URL("/handover/" + result.token, window.location.origin).href);
        if (confirm?.log) refreshHistory((value) => value + 1);
        setEditing(false);
        setConfirm(null);
      } catch {
        setError("暂时无法确认结果，请刷新清单后再试。");
      }
    });
  }
  function receipt(grant: Grant | WithReceipts) {
    return <Receipt home={home} grant={grant} key={grant.id} now={now} versions={versions} refresh={refresh} pageSize={pageSize}
      openToday={openToday}
      breed={units.find((pet) => pet.id === grant.pet_unit_id && pet.species === grant.species)?.breed ?? null}
      ask={(selection) => { setError(""); setConfirm(selection); }} />;
  }

  if (!units.length) return (
    <div className="hand-empty">
      <Image src="/friends/mail.webp" alt="" width={118} height={96} unoptimized />
      <h2>先建一个档案吧</h2>
      <p>添加照护模板后，就能请朋友帮忙了。</p>
      <Link href="/pets/new" className="pet-btn wide">新建档案</Link>
    </div>
  );

  return (
    <>
      {editing ? <Issue units={units} tasks={tasks} initial={initial} now={now}
        send={send} pending={pending} error={error} close={hasGrants ? () => setEditing(false) : undefined} />
        : <>
          <div className="pet-row hand-toolbar">
            <button className="pet-btn" type="button" onClick={() => { setError(""); setEditing(true); }}>
              <Plus size={18} />新建托管
            </button>
            <button type="button" className="care-edit" onClick={() => {
              refreshHistory((value) => value + 1);
              router.refresh();
            }}><RefreshCw size={16} />刷新清单</button>
          </div>
          {grants.map(receipt)}
          {!grants.length && <div className="hand-empty">
            <Image src="/friends/mail.webp" alt="" width={84} height={70} unoptimized />目前没有生效的托管
          </div>}
          {!!endedCount && <details className="hand-ended" open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
            <summary>已结束的托管（{endedCount}）<ChevronDown size={20} /></summary>
            {expanded && (past.data ? <>{past.data.map(receipt)}{past.pages("托管", endedCount, pageSize)}</> : past.status)}
          </details>}
          <small className="hand-foot">时间均为北京时间。已修改或停用的任务需重新授权。</small>
        </>}
      {url && <ShareLink url={url} close={() => { setUrl(""); router.refresh(); }} />}
      {today && <TodaySheet key={today} home={home} grant={today} close={() => { openToday(null); router.refresh(); }} />}
      {confirm && <Sheet title={confirm.log ? "撤销这条照护记录？" : "提前结束托管？"} pending={pending}
        close={() => setConfirm(null)}>
        <div className="pet-stack">
          <strong>{confirm.grant.pet_name} · {confirm.grant.caregiver_name}</strong>
          {confirm.log ? <>
            <p>{confirm.log.template_title} · {valueOf(confirm.log)}<br />{displayTime(confirm.log.created_at)}</p>
            <p>撤销后不再计入完成数或趋势。原记录留在历史里，需要时可以重新填写。</p>
          </> : <p>撤销后，照护人将无法再打开清单或提交记录。已经填写的记录会保留。</p>}
          {error && <p role="alert" className="form-error">{error}</p>}
          <button disabled={pending} type="button" className="pet-btn wide" onClick={() => {
            const data = new FormData();
            data.set("action", confirm.log ? "void" : "revoke");
            data.set("grant", confirm.grant.id);
            if (confirm.log) data.set("log", confirm.log.id);
            send(data);
          }}>{pending ? "正在撤销…" : "确认撤销"}</button>
          <button disabled={pending} type="button" className="care-cancel" onClick={() => setConfirm(null)}>先不撤销</button>
        </div>
      </Sheet>}
    </>
  );
}
