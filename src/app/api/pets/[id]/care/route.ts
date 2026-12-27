import { parseCare } from "@/lib/care/parse";
import { InputError } from "@/lib/pets/input";
import { checkWrite, writeForPet, type PetParams } from "@/lib/pets/write";

export function POST(request: Request, route: PetParams) {
  return writeForPet(request, route, async ({ db, home, form }, pet) => {
    const { error } = await db.rpc("save_care", parseCare(form, home, pet.id));
    if (error?.code === "PT409") throw new InputError(error.message, 409);
    if (error?.code === "23505") throw new InputError("已经记过了，请刷新核对。", 409);
    if (error?.code === "42501") throw new InputError("无法操作这条照护记录。", 403);
    checkWrite(error);
  });
}
