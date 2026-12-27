import { readAvatar } from "@/lib/pets/avatar";
import { habitatId, InputError, parseProfile } from "@/lib/pets/input";
import { isId } from "@/lib/pets/model";
import { checkWrite, writeForPet, type PetParams } from "@/lib/pets/write";

export function PATCH(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    // 001 中的列权限不允许改类型。位置变化会由 002 的触发器记录。
    const { unit_type, current_habitat_id, ...fields } = parseProfile(form);
    if (unit_type !== pet.unit_type) throw new InputError("建档后无法更改类型。");
    const revision = form.get("revision");
    if (typeof revision !== "string" || !isId(revision)) throw new InputError("请重新载入档案后再编辑。", 409);
    const previous = habitatId(form, "previous_habitat_id");
    const avatar_url = await readAvatar(form);
    const updates = previous === current_habitat_id
      ? { ...fields, avatar_url }
      : { ...fields, avatar_url, current_habitat_id };
    let query = db.from("pet_units").update(updates).eq("household_id", home).eq("id", pet.id).eq("revision", revision);
    if (previous !== current_habitat_id) {
      query = previous ? query.eq("current_habitat_id", previous) : query.is("current_habitat_id", null);
    }
    const { data, error } = await query.select("id").maybeSingle();
    checkWrite(error);
    if (!data) throw new InputError("档案已更新，本次修改没有保存。请先复制需要保留的内容，再重新载入。", 409);
  });
}
