"use client";

import Link from "next/link";
import { useState } from "react";
import { Sheet } from "./sheet";
import { useSubmit } from "./use-submit";
import type { Habitat } from "@/lib/pets/model";

export function MovePet({ id, current, habitats, aquarium }: {
  id: string; aquarium: boolean; current: string | null; habitats: Habitat[];
}) {
  const [open, setOpen] = useState(false);
  const { submit, error, pending } = useSubmit();
  const title = aquarium ? "迁移到新环境 / 换缸" : "迁移到新环境";
  const choices = habitats.filter((h) => h.id !== current);
  if (!choices.length) return (
    <div className="no-destination">
      <p>还没有可迁入的其他环境。</p>
      <Link className="pet-btn secondary wide" transitionTypes={["forward"]} href="/pets/new?type=habitat">新建环境档案</Link>
    </div>
  );
  return (
    <>
      <button type="button" className="pet-btn wide" onClick={() => setOpen(true)}>{title}</button>
      {open &&
        <Sheet title={title} pending={pending} close={() => setOpen(false)}>
          <form noValidate className="pet-form" onSubmit={(e) => {
            e.preventDefault();
            submit(`/api/pets/${id}/transfer`, "POST", new FormData(e.currentTarget), () => setOpen(false));
          }}>
            <fieldset disabled={pending} className="pet-stack">
              <input type="hidden" name="from_habitat_id" value={current ?? ""} />
              <label className="stacked">目标环境
                <select name="to_habitat_id" defaultValue={choices.length === 1 ? choices[0].id : "choose"} required>
                  {choices.length > 1 && <option value="choose" disabled>请选择目标环境</option>}
                  {choices.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </label>
              <label className="stacked">迁移备注（选填）
                <textarea rows={3} name="note" maxLength={500} placeholder={aquarium ? "如大缸爆藻，临时转入隔离缸" : "如清洁原来的小屋，临时搬家"} />
              </label>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="pet-btn wide" type="submit">{pending ? "正在迁移…" : "确认迁移"}</button>
            </fieldset>
          </form>
        </Sheet>}
    </>
  );
}
