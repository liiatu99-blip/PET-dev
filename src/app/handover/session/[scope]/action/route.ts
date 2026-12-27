import { serveHandover, privateHeaders } from "@/lib/handover/server";
import { InputError } from "@/lib/pets/input";

type Context = { params: Promise<{ scope: string }> };

function errorResponse(error: unknown) {
  const safe = error instanceof InputError ? error : new InputError("暂时无法同步，请稍后再试。", 503);
  return Response.json({ error: safe.message }, { status: safe.status, headers: privateHeaders });
}

export async function GET(_request: Request, { params }: Context) {
  try {
    return Response.json(await serveHandover((await params).scope), { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (request.headers.get("sec-fetch-site") === "cross-site" || !origin ||
      ![`https://${host}`, `http://${host}`].includes(origin)) throw new InputError("请从托管页提交。", 403);
    if (Number(request.headers.get("content-length")) > 16384) throw new InputError("提交内容过长。", 413);
    const body = await request.formData().catch(() => null);
    if (!body) throw new InputError("请提交有效表单。");
    return Response.json(await serveHandover((await params).scope, body), { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
