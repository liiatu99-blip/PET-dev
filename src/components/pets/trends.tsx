"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { Trend, TrendRange } from "@/lib/pets/history";

const LineGraph = dynamic(() => import("./line-graph"), {
  ssr: false,
  loading: () => <p className="quiet-state">正在绘制趋势…</p>,
});

const ranges = { "30": "近 30 天", "90": "近 90 天", all: "全部" } as const;

export function Trends({ pet, series, initial, range, cursor }: {
  pet: string; series: Trend[]; initial?: string; range: TrendRange; cursor?: string;
}) {
  const [id, setId] = useState(initial ?? "");
  const selected = series.find((s) => s.id === id) ?? series.find((s) => s.points.length) ?? series[0];
  return (
    <section className="trend-box" id="weight-chart">
      <div className="pet-row pet-section-heading">
        <h2>数值趋势</h2>
        {!!selected &&
          <select aria-label="选择趋势模板" value={selected.id} onChange={(e) => setId(e.target.value)}>
            {series.map((s) => <option key={s.id} value={s.id}>
              {s.title}{s.unit && `（${s.unit}）`}
            </option>)}
          </select>}
      </div>
      <nav className="trend-period" aria-label="趋势时间范围">
        {Object.entries(ranges).map(([key, label]) => <Link key={key} prefetch={false} scroll={false}
          href={{ pathname: "/pets/" + pet, query: { tab: "history", ...(initial && { metric: initial }), range: key, ...(cursor && { cursor }) } }}
          aria-current={range === key ? "page" : undefined}>{label}</Link>)}
      </nav>
      {selected?.points.length ? <>
        <div className="pet-graph"><LineGraph trend={selected} /></div>
        {selected.total && selected.total > selected.points.length && <p className="trend-note">
          共 {selected.total} 条，图中保留首尾和分段高低点。
        </p>}
      </> : <p className="quiet-state">{range !== "all" ? "这段时间没有数值记录，可以切换到「全部」。"
        : selected ? "这个模板还没有数值记录。" : "添加数值记录模板后，就能在这里查看趋势。"}</p>}
    </section>
  );
}
