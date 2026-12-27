"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { Trend } from "@/lib/pets/history";

const LineGraph = dynamic(() => import("./line-graph"), {
  ssr: false,
  loading: () => <p className="quiet-state">正在绘制趋势…</p>,
});

export function Trends({ series, initial = "" }: { series: Trend[]; initial?: string }) {
  const [id, setId] = useState(initial);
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
      {selected?.points.length
        ? <div className="pet-graph"><LineGraph trend={selected} /></div>
        : <p className="quiet-state">{selected ? "这个模板还没有数值记录。" : "添加数值记录模板后，就能在这里查看趋势。"}</p>}
    </section>
  );
}
