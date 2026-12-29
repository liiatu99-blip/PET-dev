"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Clock3, Ellipsis, MessageCircle, Plus, UserCheck } from "lucide-react";
import { changeSupply } from "@/app/supply-actions";
import { dateLabel, due, priceText, type Supply, type SupplyAction, type SupplyMember } from "@/lib/supplies/model";
import { useDaySync } from "../care/use-day-sync";
import { Pictogram, type Picture } from "../pets/pictogram";
import { SupplySheet, type Panel } from "./sheet";

type Props = {
  home: string; user: string; day: string; time: string; stamp: string; items: Supply[]; people: SupplyMember[];
};

const receipts: Record<SupplyAction, string> = {
  add: "已加入全家待买清单", stock: "记好了，下次可以直接再买", buy: "已记下这次购买",
  edit: "已更新用品", claim: "你接手了，家人可以看到", release: "已交回待买清单",
  request: "已加入待买清单", remind: "已更新提醒", remove: "已从全家补货单移除",
};

function picture(name: string): Picture {
  if (/草|苜蓿/.test(name)) return "hay";
  if (/砂|垫|清洁|除臭/.test(name)) return "clean";
  if (/滤|水族|缸/.test(name)) return "emptyTank";
  if (/粮|饲料|罐头|冻干|零食/.test(name)) return "meal";
  return "notes";
}

export function Supplies({ home, user, day, time, stamp, items, people }: Props) {
  const { offline, checking } = useDaySync(stamp, time, "supplies");
  const [pending, start] = useTransition();
  const busy = useRef(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const waiting = items.filter((item) => due(item, day));
  const later = items.filter((item) => !due(item, day))
    .sort((a, b) => (a.need_on ?? "9999").localeCompare(b.need_on ?? "9999") ||
      (b.bought_on ?? "").localeCompare(a.bought_on ?? ""));
  const paused = pending || offline || checking;
  const selected = panel?.item;
  const stale = !!selected && !items.some((item) => item.id === selected.id && item.revision === selected.revision);
  const connection = offline ? "暂时无法同步。联网后请核对家人有没有接手。" : "";

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 3000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function label(id: string) {
    if (id === user) return "我";
    const person = people.find((p) => p.user_id === id);
    return person?.display_name ?? (person?.role === "owner" ? "户主" : "家人");
  }

  function open(next: Panel | null) {
    setPanel(next);
    setError("");
    setFeedback("");
  }

  function save(action: SupplyAction, item?: Supply, form = new FormData()) {
    if (paused || busy.current || stale) return;
    busy.current = true;
    setError("");
    setFeedback("");
    form.set("action", action);
    form.set("home", home);
    form.set("user", user);
    if (item) {
      form.set("id", item.id);
      form.set("revision", item.revision);
    }
    start(async () => {
      try {
        const result = await changeSupply(form);
        if (result.error) return setError(result.error);
        setPanel(null);
        setFeedback(receipts[action]);
      } catch {
        setError("连接中断，暂时无法确认是否已保存。请先联网核对。");
      } finally {
        busy.current = false;
      }
    });
  }

  function row(item: Supply) {
    const active = due(item, day);
    const mine = item.claimed_by === user;
    const taken = !!item.claimed_by && !mine;
    return (
      <li key={item.id} aria-label={item.name} className="supply-item">
        <div className="supply-info">
          <Pictogram name={picture(item.name)} />
          <div>
            <strong>{item.name}</strong>
            {item.spec && <p>{item.spec}</p>}
            {item.bought_on && <p className="supply-last">
              {dateLabel(item.bought_on, day)}{item.bought_by ? " · " + label(item.bought_by) + "买的" : "买的"}
              {item.price_fen !== null && <b>¥{priceText(item.price_fen)}</b>}
            </p>}
          </div>
          {!taken && <button className="icon-action" type="button" aria-label={item.name + "的更多操作"}
            disabled={pending} onClick={() => open({ view: "menu", item })}><Ellipsis /></button>}
        </div>
        {item.claimed_by && <div className="supply-claimed">
          <UserCheck size={17} />{label(item.claimed_by)}已接手{taken && "，不用重复买"}
        </div>}
        {!taken && <div className="supply-actions">
          {active ? <>
            <button type="button" className="supply-ask" onClick={() => open({ view: "quote", item })}
              disabled={paused}><MessageCircle size={16} />问门店</button>
            {mine ? <button type="button" disabled={paused} onClick={() => save("release", item)}>交回待买</button>
              : people.length > 1 && <button type="button" className="pet-btn" disabled={paused}
                onClick={() => save("claim", item)}>我来买</button>}
            <button type="button" className={mine || people.length === 1 ? "pet-btn" : "pet-btn secondary"} disabled={paused}
              onClick={() => open({ view: "buy", item })}>买好了</button>
          </> : <>
            <button type="button" className="supply-clock" disabled={pending} onClick={() => open({ view: "remind", item })}>
              <Clock3 size={16} />{item.need_on ? dateLabel(item.need_on, day) + "提醒" : "设提醒"}
            </button>
            <button type="button" className="pet-btn secondary" disabled={paused}
              onClick={() => save("request", item)}>加入待买</button>
          </>}
        </div>}
      </li>
    );
  }

  return (
    <>
      {items.length ? <div className="supply-top">
        <p>{people.length > 1 ? "接手后，家人就知道谁去买。" : "买过的用品，下次不用重填。"}</p>
        <button className="pet-btn" type="button" disabled={pending} onClick={() => open({ view: "add" })}>
          <Plus size={18} />添用品
        </button>
      </div> : <section className="supply-empty">
        <div className="supply-doodles"><Pictogram name="clean" /><Pictogram name="meal" /><Pictogram name="hay" /></div>
        <h2>家里什么快用完了？</h2>
        <p>记下名字和规格，家人就能接手去买。<br />买好后，还能提醒下次补货。</p>
        <button type="button" className="pet-btn wide" onClick={() => open({ view: "add" })}><Plus size={20} />添一件用品</button>
      </section>}
      {!panel && (error || connection) && <p role="alert" className="form-error">{connection || error}</p>}
      {feedback && <div className="care-toast" role="status"><Check size={18} />{feedback}</div>}
      {!!waiting.length && <section className="supply-group">
        <h2>这次要买 <small>{waiting.length} 件</small></h2>
        <ul>{waiting.map(row)}</ul>
      </section>}
      {!!later.length && <section className="supply-group">
        <h2>暂时不缺 <small>{later.length} 件</small></h2>
        <ul>{later.map(row)}</ul>
      </section>}
      {panel && <SupplySheet key={panel.view} panel={panel} open={open} save={save} pending={pending}
        paused={paused} stale={stale} error={connection || error} day={day} />}
    </>
  );
}
