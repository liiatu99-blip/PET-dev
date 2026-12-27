"use client";

import { CalendarDays } from "lucide-react";
import { useState } from "react";

// 仍使用系统日期选择器。失焦后的中文日期不随设备的月日顺序或十二小时制变化。
export function CalendarInput({ name, value, onChange, max, withTime = false, required = false }: {
  name: string; value?: string; onChange?: (value: string) => void; max?: string; withTime?: boolean; required?: boolean;
}) {
  const [local, setLocal] = useState(value ?? "");
  const date = onChange ? value : local;
  const label = date ? date.replace("-", "年").replace("-", "月").replace(/(\d\d)(T|$)/, "$1日 ") : "请选择日期" + (withTime ? "和时间" : "");
  return (
    <span className="calendar-input">
      <input type={withTime ? "datetime-local" : "date"} name={name} value={date}
        required={required} max={max} onChange={(e) => (onChange ?? setLocal)(e.target.value)} />
      <span aria-hidden="true" data-empty={!date}>{label}<CalendarDays size={18} /></span>
    </span>
  );
}
