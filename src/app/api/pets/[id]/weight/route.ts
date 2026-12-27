import { beijingInstant, field, InputError, parseWeight } from "@/lib/pets/input";
import { isId } from "@/lib/pets/model";
import { checkWrite, writeForPet, type PetParams } from "@/lib/pets/write";

export function POST(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    if (pet.unit_type !== "individual") throw new InputError("只有个体档案能记录体重。");
    const key = field(form, "request", 36, "提交编号");
    const original = field(form, "original", 36, "原记录");
    const undo = form.get("action") === "undo";
    if (!isId(key) || (original && !isId(original)) || (undo && !original)) {
      throw new InputError("请重新选择称重记录。");
    }
    const { p_weight, p_weight_unit } = undo ? { p_weight: null, p_weight_unit: null } : parseWeight(form);
    const at = field(form, "measured_at", 16, "称重时间", form.get("backdate") === "true");
    const { error } = await db.rpc("save_weight", {
      p_home: home, p_pet: pet.id, p_request: key, p_value: p_weight, p_unit: p_weight_unit,
      p_at: !original && at ? beijingInstant(at) : null, p_original: original || null, p_undo: undo,
    });
    if (error?.code === "PT409") throw new InputError(error.message, 409);
    checkWrite(error);
  });
}
