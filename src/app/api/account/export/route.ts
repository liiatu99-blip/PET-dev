import { confirmPassword } from "@/lib/account-service";
import { createClient } from "@/lib/supabase/server";
import { shanghaiTime } from "@/lib/care/plan";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || ![`https://${host}`, `http://${host}`].includes(origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return fail("请从账号页发起下载。", 403);
  }
  if (Number(request.headers.get("content-length")) > 8192) return fail("请检查密码长度。", 413);
  try {
    const form = await request.formData().catch(() => null);
    if (!form) return fail("请填写当前密码。", 400);
    const verified = await confirmPassword(form);
    if (!verified.auth) return fail(verified.error, 403);
    await verified.auth.signOut({ scope: "local" });
    const db = await createClient();
    if (!db) return fail("登录已过期，请重新登录。", 401);
    const { data, error } = await db.rpc("export_pet_data", {});
    if (error || !data) return fail("暂时无法导出，请稍后再试。", 503);
    const now = new Date();
    return Response.json({ version: 1, exported_at: now.toISOString(), email: verified.account.email, data }, {
      headers: { ...headers, "Content-Disposition": `attachment; filename="PET-${shanghaiTime(now).day}.json"` },
    });
  } catch {
    return fail("暂时无法导出，请检查网络后再试。", 503);
  }
}
