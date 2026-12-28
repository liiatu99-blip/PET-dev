"use client";

import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import type { Trend } from "@/lib/pets/history";

export default function LineGraph({ trend }: { trend: Trend }) {
  const sameDay = trend.points.every((point) => point.date.slice(0, 10) === trend.points[0].date.slice(0, 10));
  const crossesYear = trend.points[0].date.slice(0, 4) !== trend.points.at(-1)!.date.slice(0, 4);
  const axis = { fontSize: 12, fill: "#584f49" };
  return (
    <LineChart responsive width="100%" height={162} data={trend.points}
      margin={{ top: 9, right: 16, left: 0, bottom: 0 }}
      title={`${trend.title}数值趋势，${trend.total ?? trend.points.length} 条记录`}>
      <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#d8cec6" />
      <XAxis dataKey="date" tick={axis} tickLine={false} axisLine={{ stroke: "#ac9e95" }}
        minTickGap={14} tickMargin={8} tickFormatter={(date: string) => sameDay && date.length > 10 ? date.slice(11)
          : date.slice(crossesYear ? 2 : 5, 10).replaceAll("-", "/")} />
      <YAxis domain={["auto", "auto"]} width="auto" tick={axis} tickLine={false} axisLine={false} tickCount={5} />
      <Tooltip isAnimationActive={false} separator=" " contentStyle={{
        borderRadius: 9, borderColor: "var(--line)", backgroundColor: "var(--paper)", maxWidth: "min(64vw, 245px)",
        whiteSpace: "normal", overflowWrap: "anywhere",
      }} />
      <Line type="linear" dataKey="value" name={trend.title} unit={trend.unit} stroke="var(--blue)"
        strokeWidth={2.7} dot={trend.points.length > 14 ? false : { r: 4.9, stroke: "var(--color-ink)", fill: "var(--yellow)", strokeWidth: 2 }}
        activeDot={{ r: 6, fill: "var(--yellow)", stroke: "var(--color-ink)", strokeWidth: 2 }} isAnimationActive={false} />
    </LineChart>
  );
}
