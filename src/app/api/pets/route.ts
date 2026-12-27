import { readAvatar } from "@/lib/pets/avatar";
import { parseProfile, parseWeight, InputError } from "@/lib/pets/input";
import { checkWrite, creationRequest, write } from "@/lib/pets/write";

export function POST(request: Request) {
  return write(request, async ({ db, home, form }) => {
    const profile = parseProfile(form);
    const avatar_url = await readAvatar(form);
    const weight = parseWeight(form, true);
    if (weight.p_weight !== null && profile.unit_type !== "individual") throw new InputError("只有个体档案能记录体重。");
    const { data, error } = await db.rpc("create_pet_once", {
      p_home: home, p_request: creationRequest(form), p_profile: { ...profile, avatar_url }, ...weight,
    });
    checkWrite(error);
    if (!data) throw new Error("建档失败。");
    return data;
  });
}
