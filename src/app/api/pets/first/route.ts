import { parseFirst } from "@/lib/care/first";
import { InputError } from "@/lib/pets/input";
import { checkWrite, write } from "@/lib/pets/write";

export function POST(request: Request) {
  return write(request, async ({ db, home, form }) => {
    const { data, error } = await db.rpc("start_first_pet", { p_home: home, ...parseFirst(form) });
    if (error?.code === "PT409") throw new InputError("家里已经有档案了，正在更新清单。", 409);
    checkWrite(error);
    if (!data) throw new Error("暂时无法建档。");
    return data;
  });
}
