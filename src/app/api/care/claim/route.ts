import { claimArgs } from "@/lib/care/parse";
import { InputError } from "@/lib/pets/input";
import { checkWrite, write } from "@/lib/pets/write";

export function POST(request: Request) {
  return write(request, async ({ db, home, userId, form }) => {
    const { data, error } = await db.rpc("change_care_claim", claimArgs(form, home, userId));
    if (error?.code === "42501") throw new InputError("这项任务已不可用，请核对当前家庭。", 403);
    checkWrite(error);
    if (!data) throw new Error("Missing care claim receipt");
    return data;
  });
}
