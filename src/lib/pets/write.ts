import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { readAccount } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { InputError } from "./input";
import { isId, maxAvatarBytes, type Pet } from "./model";

export type PetParams = { params: Promise<{ id: string }> };
type Target = Pick<Pet, "id" | "unit_type" | "species" | "breed" | "current_habitat_id">;
export type WriteContext = { db: SupabaseClient<Database>; home: string; userId: string; form: FormData };

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

// 兼容没有请求号的旧客户端。新页面在响应丢失后使用原来的编号。
export function creationRequest(form: FormData) {
  const request = form.get("request");
  if (request === null) return randomUUID();
  if (typeof request !== "string" || !isId(request)) throw new InputError("提交编号无效，请重新打开表单。");
  return request;
}

export function checkWrite(error: { code: string; message: string } | null) {
  if (!error) return;
  switch (error.code) {
    case "PT400": throw new InputError(error.message);
    case "PT409": throw new InputError(error.message || "记录已变化，请刷新后重试。", 409);
    case "42501":
    case "23503": throw new InputError("档案或目标环境不可用。", 404);
    case "23514": throw new InputError("请检查档案类型、物种和品种是否匹配。");
    case "22023":
    case "22P02": throw new InputError("请检查填写的内容。");
    default: throw new Error("数据库写入失败。");
  }
}

export async function write(request: Request, perform: (ctx: WriteContext) => Promise<string>) {
  try {
    const origin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && ![`https://${request.headers.get("host")}`, `http://${request.headers.get("host")}`].includes(origin))) {
      return fail("请从本应用发起操作。", 403);
    }
    const account = await readAccount();
    if (!account) return fail("请重新登录。", 401);
    if (!account.membership) return fail("请先创建家庭。", 403);
    const db = await createClient();
    if (!db) return fail("账户服务暂不可用。", 503);
    if (Number(request.headers.get("content-length")) > maxAvatarBytes + 64 * 1024) {
      return fail("提交的内容过大，请选择小于 6 兆的照片。", 413);
    }
    const form = await request.formData().catch(() => null);
    if (!form) return fail("请提交有效的表单。", 400);
    const home = account.membership.households.id;
    // 多标签页切换账号后，旧页面不能把新档案和私密备注写进另一个家庭。
    if (form.has("expected_home") && form.get("expected_home") !== home) {
      return fail("当前家庭已经切换。请重新打开页面，确认家庭后再填写。", 409);
    }
    const id = await perform({ db, home, userId: account.userId, form });
    revalidatePath("/");
    revalidatePath("/pets", "layout");
    return Response.json({ id }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof InputError) return fail(error.message, error.status);
    return fail("暂时无法保存，请稍后重试。", 500);
  }
}

export function writeForPet(request: Request, route: PetParams,
  perform: (ctx: WriteContext, pet: Target) => Promise<void>) {
  return write(request, async (ctx) => {
    const { id } = await route.params;
    if (!isId(id)) throw new InputError("档案不存在或无法访问。", 404);
    const { data, error } = await ctx.db.from("pet_units").select("id, unit_type, species, breed, current_habitat_id")
      .eq("household_id", ctx.home).eq("id", id).maybeSingle();
    checkWrite(error);
    if (!data) throw new InputError("档案不存在或无法访问。", 404);
    await perform(ctx, data);
    return id;
  });
}
