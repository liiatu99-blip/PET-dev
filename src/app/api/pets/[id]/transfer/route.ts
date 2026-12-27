import { field, habitatId, InputError } from "@/lib/pets/input";
import { checkWrite, writeForPet, type PetParams } from "@/lib/pets/write";

export function POST(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    if (pet.unit_type === "habitat") throw new InputError("环境本身不能迁移。");
    const from = habitatId(form, "from_habitat_id");
    const to = habitatId(form, "to_habitat_id");
    if (from === to) throw new InputError("请选择不同的目标环境。");
    const { error } = await db.rpc("transfer_pet_unit", {
      p_household_id: home,
      p_unit_id: pet.id,
      p_expected_habitat_id: from,
      p_to_habitat_id: to,
      p_note: field(form, "note", 500, "迁移备注") || null,
    });
    checkWrite(error);
  });
}
