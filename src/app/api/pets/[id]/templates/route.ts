import { InputError, parseTemplate } from "@/lib/pets/input";
import { isId, recommendations } from "@/lib/pets/model";
import { checkWrite, creationRequest, writeForPet, type PetParams } from "@/lib/pets/write";

export function POST(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    const presets = form.get("operation") === "presets";
    const selected = new Set(form.getAll("preset"));
    const tasks = presets
      ? recommendations(pet.species, pet.breed, pet.unit_type).filter((item) => selected.has(item.title))
      : [parseTemplate(form)];
    if (presets && (!tasks.length || tasks.length !== selected.size)) throw new InputError("请选择常用照护模板。");
    if (tasks.some((item) => item.tracks_weight) && pet.unit_type !== "individual") {
      throw new InputError("只能为个体记录体重。");
    }
    const { error } = await db.rpc("create_care_templates", {
      p_home: home, p_request: creationRequest(form), p_pet: pet.id, p_tasks: tasks, p_presets: presets,
    });
    checkWrite(error);
  });
}

export function PATCH(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    const id = form.get("template_id");
    if (typeof id !== "string" || !isId(id)) throw new InputError("请选择有效的模板。");
    const revision = form.get("revision");
    const active = form.get("is_active");
    if (active !== null && active !== "true" && active !== "false") throw new InputError("模板状态无效。");
    const fields = active === null ? parseTemplate(form) : { is_active: active === "true" };
    if ("tracks_weight" in fields && fields.tracks_weight && pet.unit_type !== "individual") {
      throw new InputError("只能为个体记录体重。");
    }
    const missing = new InputError("模板不存在或无法访问。", 404);
    if (typeof revision !== "string" || !isId(revision)) throw missing;
    const { data, error } = await db.from("care_templates").update(fields)
      .eq("id", id).eq("household_id", home).eq("pet_unit_id", pet.id).eq("revision", revision).select("id").maybeSingle();
    checkWrite(error);
    if (!data) {
      const existing = await db.from("care_templates").select("id")
        .eq("id", id).eq("household_id", home).eq("pet_unit_id", pet.id).maybeSingle();
      checkWrite(existing.error);
      if (!existing.data) throw missing;
      throw new InputError("家人已更新这项任务，本次修改没有保存。请核对最新模板后再试。", 409);
    }
  });
}
