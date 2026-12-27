"use client";

import Image from "next/image";
import { ArrowLeft, Pencil, Search, X } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { breedError, breedNoun, findBreed, pickerTitle, type BreedSpecies } from "@/lib/pets/breeds";
import { breedIndex } from "@/lib/pets/breed-search";
import { Avatar } from "./summary";
import { Scene } from "../brand";
import { usePaperDialog } from "./use-paper-dialog";
import "./breed-picker.css";

type PickerProps = {
  species: BreedSpecies | null;
  value: string;
  choose: (breed: string, group?: BreedSpecies) => void;
  close: () => void;
};

// 浏览器的图片懒加载可能预取好几屏。保留所有名字和按钮，图片只提前约两行。
// 同一个弹层共享一个观察器，切换筛选或关闭弹层时由 React 的 ref 清理函数解除观察。
function createImageQueue() {
  const pending = new Map<Element, () => void>();
  let observer: IntersectionObserver | undefined;

  return (slot: HTMLSpanElement, load: () => void) => {
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) pending.get(entry.target)?.();
      }
    }, { root: slot.closest(".breed-scroll"), rootMargin: "260px 0px" });
    pending.set(slot, load);
    observer.observe(slot);
    return () => {
      pending.delete(slot);
      observer?.unobserve(slot);
      if (!pending.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}

function BreedImage({ src, queue }: { src: string; queue?: ReturnType<typeof createImageQueue> }) {
  const [near, setNear] = useState(false);
  const watch = useCallback((slot: HTMLSpanElement | null) => {
    if (slot && queue) return queue(slot, () => setNear(true));
  }, [queue]);

  if (queue && !near && typeof IntersectionObserver !== "undefined") {
    return <span ref={watch} className="breed-slot" aria-hidden="true" />;
  }
  return <Image src={src} width={256} height={256} alt="" unoptimized draggable={false} />;
}

function ManualBreed({ species, initial, choose, back }: {
  species: BreedSpecies; initial: string; choose: PickerProps["choose"]; back: () => void;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const trimmed = text.trim();
  const noun = breedNoun(species);
  useLayoutEffect(() => { input.current?.focus(); }, []);

  return (
    <form className="manual-breed" onSubmit={(event) => {
      event.preventDefault();
      const issue = breedError(species, trimmed);
      if (issue) {
        setError(issue);
        input.current?.focus();
      } else {
        choose(findBreed(species, trimmed)?.name ?? trimmed);
      }
    }}>
      <header className="breed-toolbar">
        <button type="button" aria-label={`返回选${noun}`} onClick={back}><ArrowLeft size={25} /></button>
        <h2 id="breed-title">手动填写{noun}</h2>
        <button type="submit" className="pet-btn">确定</button>
      </header>
      <label className="stacked">
        {noun}名称
        <input ref={input} value={text} maxLength={40} placeholder="写下你熟悉的叫法"
          aria-invalid={!!error} onChange={(event) => { setText(event.target.value); setError(""); }} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Avatar unit_type="individual" species={species} breed={trimmed} avatar_url={null} />
      <p className="manual-hint">{findBreed(species, trimmed) ? "已找到对应的插画" : "没有对应插画时，使用默认头像"}</p>
    </form>
  );
}

export default function BreedPicker({ species, value, choose: pick, close: cancel }: PickerProps) {
  const { dialog, dismiss } = usePaperDialog();
  const choose: PickerProps["choose"] = (breed, group) => dismiss(() => pick(breed, group));
  const close = () => dismiss(cancel);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const index = useMemo(() => breedIndex(species), [species]);
  const [queue] = useState(createImageQueue);
  const current = species ? findBreed(species, value) : undefined;
  const [all, setAll] = useState(!!current && !index.common.includes(current));
  const [filter, setFilter] = useState("");
  const noun = species ? breedNoun(species) : "宠物";
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(false);
  const term = query.trim();
  const options = term ? index.search(term) : all ? index.browse(filter) : index.common;

  useLayoutEffect(() => {
    if (manual) return;
    if (!species) search.current?.focus({ preventScroll: true });
    else dialog.current?.querySelector<HTMLElement>("#breed-title")?.focus({ preventScroll: true });
    const panel = scroller.current;
    const active = panel?.querySelector(".breed-option[aria-pressed=true]");
    if (panel && active && active.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom - 12) {
      panel.scrollTop += active.getBoundingClientRect().top - panel.getBoundingClientRect().top - 23;
    }
  }, [dialog, manual, species]);

  function resetScroll() {
    if (scroller.current) scroller.current.scrollTop = 0;
  }

  return (
    <dialog ref={dialog} className="breed-picker" aria-labelledby="breed-title"
      onCancel={(event) => { event.preventDefault(); if (manual) setManual(false); else close(); }}>
      {manual && species ? (
        <ManualBreed species={species} initial={term || (current ? "" : value)}
          choose={choose} back={() => setManual(false)} />
      ) : (
        <>
          <header className="breed-toolbar">
            <button type="button" aria-label="关闭" onClick={close}><X size={27} /></button>
            <h2 id="breed-title" tabIndex={-1}>{species ? pickerTitle(species) : "按名字找"}</h2>
            {species && <button type="button" onClick={() => choose("")}>暂不选</button>}
          </header>
          <div className="breed-search">
            <Search size={22} aria-hidden="true" />
            <input type="search" ref={search} aria-label={`搜索${noun}`} placeholder={species ? `搜${noun}、别名或拼音` : "试试龙猫、金丝熊、六角恐龙"}
              autoComplete="off" maxLength={40} value={query} onChange={(e) => {
                setQuery(e.target.value);
                resetScroll();
              }} />
            {query && (
              <button type="button" aria-label="清空搜索" className="icon-action"
                onClick={() => { setQuery(""); resetScroll(); search.current?.focus(); }}><X size={20} /></button>
            )}
          </div>
          {!term && species ? (
            <div className="breed-filters" role="group" aria-label={`${noun}范围`}>
              {["常见", "全部"].map((title) => (
                <button key={title} type="button" aria-pressed={all === (title === "全部")}
                  onClick={() => { setAll(title === "全部"); setFilter(""); resetScroll(); }}>
                  <span>{title}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="breed-count" role="status">
              {!term ? "也可以搜别名、拼音或英文" : options.length ? `找到 ${options.length} 个结果` : `没有找到匹配的${noun}`}
            </p>
          )}
          {all && !term && index.sections.length > 0 && (
            <div role="group" className="breed-sections" aria-label="按类别筛选">
              {["", ...index.sections].map((section) => (
                <button key={section} type="button" aria-pressed={filter === section}
                  onClick={() => { setFilter(section); resetScroll(); }}>{section || "不限"}</button>
              ))}
            </div>
          )}
          {all && !term && index.sections.length === 0 && (
            <div role="group" className="breed-letters" aria-label="按拼音首字母筛选"
              style={{ gridTemplateColumns: `repeat(${Math.ceil((index.letters.length + 1) / 2)}, minmax(0, 1fr))` }}>
              {["", ...index.letters].map((initial) => (
                <button type="button" key={initial} aria-pressed={initial === filter}
                  aria-label={initial ? `首字母 ${initial}` : "不限首字母"}
                  onClick={() => { setFilter(initial); resetScroll(); }}>{initial || "全"}</button>
              ))}
            </div>
          )}
          <div className="breed-scroll" ref={scroller}>
            {options.length > 0 ? (
              <div key={term ? "search" : all ? filter : "common"} className="breed-grid" data-cross={!species || undefined} data-common={(!all && !term) || undefined}>
                {options.map((item) => (
                  <button key={item.id} type="button" className="breed-option" aria-label={item.name}
                    aria-describedby={!species || item.hint ? `hint-${item.id}` : undefined}
                    data-circle={item.name.length > 3 || item.hint || all || term ? "portrait" : "full"}
                    aria-pressed={item === current} onClick={() => choose(item.name, species ? undefined : item.species)}>
                    <BreedImage src={item.image} queue={options.length > 18 && item !== current ? queue : undefined} />
                    <span>{item.name}{(!species || item.hint) && <small id={`hint-${item.id}`}>{species ? item.hint : item.species}</small>}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="breed-missing">
                {species === "犬" || species === "猫" ? <Scene name={species === "犬" ? "sniff" : "seek"} />
                  : <div className="missing-companion"><Avatar unit_type="individual" species={species ?? "其他"}
                      avatar_url={null} breed={null} /></div>}
                <p>{species ? "换个叫法再搜搜，或直接写下来。" : "可以换个名字，或用刚才输入的名字建档。"}</p>
              </div>
            )}
          </div>
          {species ? <footer>
            <button type="button" onClick={() => setManual(true)}>
              <Pencil size={20} aria-hidden="true" /><span>{!current && value && !term ? `修改自填${noun}` : `手动填写${noun}`}</span>
            </button>
          </footer> : term && !options.length && <footer>
            <button type="button" onClick={() => choose(term, "其他")}>
              <Pencil size={20} aria-hidden="true" /><span>填作其他种类</span>
            </button>
          </footer>}
        </>
      )}
    </dialog>
  );
}
