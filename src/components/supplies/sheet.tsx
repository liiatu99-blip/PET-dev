"use client";

import { useRef, useState } from "react";
import { Check, Clock3, Copy, Pencil, Trash2 } from "lucide-react";
import { dateLabel, due, inquiry, priceText, reminderDate, reminderDays, type Supply, type SupplyAction } from "@/lib/supplies/model";
import { Sheet } from "../pets/sheet";

export type Panel = { view: "add"; item?: never }
  | { view: "menu" | "buy" | "edit" | "quote" | "remind" | "remove"; item: Supply };

type Props = {
  panel: Panel; day: string; pending: boolean; paused: boolean; stale: boolean; error: string;
  open: (panel: Panel | null) => void;
  save: (action: SupplyAction, item?: Supply, form?: FormData) => void;
};

const titles = {
  add: "添一件用品", menu: "管理用品", buy: "记下这次购买", edit: "修改用品",
  quote: "问问门店", remind: "补货提醒", remove: "移除这件用品？",
};

function Quote({ item, paused }: { item: Supply; paused: boolean }) {
  const text = inquiry(item);
  const field = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState<"done" | "manual" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("done");
    } catch {
      field.current?.focus();
      field.current?.select();
      setResult("manual");
    }
  }
  return (
    <div className="pet-stack pet-form supply-quote">
      <label className="stacked">询价文字
        <textarea rows={5} ref={field} readOnly value={text} />
      </label>
      <p className="quiet-state">只复制上面这段话。请核对后自行发给门店，PET 不会自动发送。</p>
      <button className="pet-btn wide" type="button" disabled={paused} onClick={copy}>
        {result === "done" ? <><Check size={19} />已复制</> : <><Copy size={18} />复制询价文字</>}
      </button>
      {result && <p role="status" className="quiet-state">{result === "done"
        ? "已复制，可以粘贴到你和店家的聊天里。" : "浏览器没有自动复制，请长按上面的文字手动复制。"}</p>}
    </div>
  );
}

const intervals = [7, 14, 30];

function Reminder({ initial, required, day }: { initial: number | null; required: boolean; day: string }) {
  const [choice, setChoice] = useState<number | "custom" | null>(
    initial && !intervals.includes(initial) ? "custom" : initial);
  const [custom, setCustom] = useState(choice === "custom" ? String(initial) : "");
  const value = choice === "custom" ? custom.normalize("NFKC") : choice?.toString() ?? "";
  const valid = /^[1-9]\d{0,2}$/.test(value) && Number(value) <= 365;
  return (
    <fieldset className="stacked">
      <legend className="field-name">几天后提醒补货{!required && <small>选填</small>}</legend>
      <div className="supply-days">
        {intervals.map((n) => <button key={n} type="button" aria-pressed={choice === n}
          onClick={() => setChoice(n)}>{n} 天</button>)}
        <button type="button" aria-pressed={choice === "custom"} onClick={() => setChoice("custom")}>自定</button>
        {!required && <button type="button" aria-pressed={choice === null} onClick={() => setChoice(null)}>不提醒</button>}
      </div>
      {choice === "custom" ? <input name="days" aria-label="自定天数" type="text" inputMode="numeric" required
        value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="填 1 至 365 天" />
        : <input name="days" type="hidden" value={value} />}
      <small>{valid ? dateLabel(reminderDate(day, Number(value)), day) + "在全家的照护首页提醒。"
        : choice === null ? "以后需要时，可直接加入待买。" : "从今天算起，填 1 至 365 天。"}</small>
    </fieldset>
  );
}

export function SupplySheet({ panel, day, open, save, pending, paused, stale, error }: Props) {
  const { view, item } = panel;
  const [stock, setStock] = useState(false);
  const buying = view === "buy" || (view === "add" && stock);
  const editingPrice = view === "edit" && !!item.bought_on;
  const close = () => open(null);
  const submit = view === "add" ? (stock ? "记下购买" : "加入待买")
    : view === "buy" ? "确认买好了" : view === "remove" ? "确认移除" : "保存";
  return (
    <Sheet title={titles[view]} close={close} pending={pending}>
      {stale ? <div className="pet-stack">
        <p role="alert">家人刚更新了这件用品，请核对最新状态。</p>
        <button className="pet-btn wide" type="button" onClick={close}>回到补货单</button>
      </div> : view === "quote" ? <>
        <Quote item={item} paused={paused} />
        {error && <p role="alert" className="form-error">{error}</p>}
      </> : view === "menu" ? <div className="supply-menu">
        <strong>{item.name}{item.spec && " · " + item.spec}</strong>
        <button type="button" onClick={() => open({ view: "edit", item })}>
          <Pencil size={19} />修改用品{item.bought_on && "和上次价格"}
        </button>
        {!item.claimed_by && <button type="button" onClick={() => open({ view: "remind", item })}>
          <Clock3 size={19} />{due(item, day) ? "还够用，晚点提醒" : "调整补货提醒"}
        </button>}
        <button className="supply-danger" type="button" onClick={() => open({ view: "remove", item })}>
          <Trash2 size={19} />从补货单移除
        </button>
      </div> :
        <form className="pet-form pet-stack" onSubmit={(event) => {
          event.preventDefault();
          save(stock ? "stock" : view, item, new FormData(event.currentTarget));
        }}>
          {view === "add" && <div className="supply-choices" role="group" aria-label="现在要买吗">
            <button type="button" aria-pressed={!stock} onClick={() => setStock(false)}>快用完了</button>
            <button type="button" aria-pressed={stock} onClick={() => setStock(true)}>今天买过</button>
          </div>}
          {item && view !== "edit" && <div>
            <strong>{item.name}</strong>{item.spec && <p>{item.spec}</p>}
            {view === "buy" && item.price_fen !== null && <small>上次花了 ¥{priceText(item.price_fen)}</small>}
          </div>}
          {(view === "add" || view === "edit") && <>
            <label className="stacked">用品名称
              <input name="name" required maxLength={40} defaultValue={item?.name}
                autoComplete="off" placeholder="如，豆腐猫砂" />
            </label>
            <label className="stacked"><span>规格和数量 <small>（选填）</small></span>
              <input name="spec" maxLength={60} defaultValue={item?.spec}
                autoComplete="off" placeholder="如，原味 6 L × 2 袋" />
            </label>
          </>}
          {(buying || editingPrice) && <label className="stacked">
            <span>{editingPrice ? "上次实付" : "这次实付"}（元）<small>选填</small></span>
            <input name="price" type="text" inputMode="decimal"
              defaultValue={editingPrice && item?.price_fen != null ? priceText(item.price_fen) : ""}
              autoComplete="off" placeholder="如，39.90" />
          </label>}
          {(buying || view === "remind") && <Reminder
            day={day} initial={view === "remind" ? reminderDays(item, day) : item?.remind_days ?? null}
            required={view === "remind" && !item.bought_on} />}
          {view === "remove" && <p>这件用品会从全家补货单移除，上次购买信息和提醒也会一起清除。</p>}
          {error && <p role="alert" className="form-error">{error}</p>}
          <button className={"pet-btn wide" + (view === "remove" ? " supply-danger" : "")} type="submit"
            disabled={paused}>{pending ? "保存中…" : submit}</button>
          {view === "remove" && <button type="button" className="pet-btn wide secondary" disabled={pending}
            onClick={close}>取消</button>}
        </form>}
    </Sheet>
  );
}
