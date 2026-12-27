import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { InputError, field } from "@/lib/pets/input";
import { isId } from "@/lib/pets/model";
import { validDay } from "@/lib/pets/growth";
import { readSession } from "./model";

const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const secretFormat = /^[0-9a-f]{64}$/;
const missing = () => new InputError("托管链接不可用，可能已到期、撤销或已在其他浏览器接收。", 410);
export const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow",
};

type Proof = { p_digest: string; p_browser: string };
type Operation = { p_action: "read" | "accept" } | {
  p_action: "record"; p_task: string; p_request: string; p_day: string; p_value: string | null;
};

async function call(proof: Proof, args: Operation) {
  const { data, error } = await createAdminClient().rpc("handover_session", { ...proof, ...args });
  // RPC 在持锁事务内再次验证范围、接收浏览器、过期与撤销状态。
  if (error) {
    if (error.code === "PT410" || error.code === "42501") throw missing();
    if (error.code === "PT409") throw new InputError(error.message, 409);
    if (error.code === "PT400") throw new InputError(error.message);
    if (error.code === "23505") throw new InputError("今天已经记录，请刷新查看。", 409);
    if (error.code === "22023") throw new InputError("请核对数值或观察内容。");
    throw new Error("托管服务暂时不可用。");
  }
  const session = readSession(data);
  if (!(Date.parse(session.expires) > Date.now())) throw missing();
  return session;
}

const cookieName = (scope: string) => "pet_care_" + scope;

// 链接只交换一次 HttpOnly 凭据，地址栏改为不能单独授权的短标识。
// 访问预览不会绑定设备，必须点击接收。每个授权独立，避免同时打开两份托管时串单。
export async function exchange(token: string) {
  if (!secretFormat.test(token)) throw missing();
  const hash = digest(token);
  const scope = hash.slice(0, 24);
  const name = cookieName(scope);
  const existing = (await cookies()).get(name)?.value.split(".")[1];
  const nonce = existing && secretFormat.test(existing) ? existing : randomBytes(32).toString("hex");
  const view = await call({ p_digest: hash, p_browser: digest(nonce) }, { p_action: "read" });
  return { scope, name, value: token + "." + nonce, expires: new Date(view.expires) };
}

export async function serveHandover(scope: string, form?: FormData) {
  if (!/^[a-f0-9]{24}$/.test(scope)) throw missing();
  const value = (await cookies()).get(cookieName(scope))?.value ?? "";
  const [token, nonce] = value.split(".");
  if (!secretFormat.test(token) || !secretFormat.test(nonce) || digest(token).slice(0, 24) !== scope) throw missing();
  const proof = { p_digest: digest(token), p_browser: digest(nonce) };
  const session = await call(proof, { p_action: "read" });
  if (!form) return session;
  if (form.get("action") === "accept") return call(proof, { p_action: "accept" });
  if (!session.accepted || form.get("action") !== "record") throw new InputError("请先接收托管。", 403);
  const task = field(form, "task", 36, "任务");
  const request = field(form, "request", 36, "提交编号");
  const day = field(form, "day", 10, "日期");
  if (!isId(task) || !isId(request) || !validDay(day)) throw new InputError("请重新选择任务。");
  const selected = session.tasks.find((t) => t.id === task);
  if (!selected) throw new InputError("任务未授权或已变更，请联系主人。", 403);
  if (day !== session.day) throw new InputError("日期已变更，请刷新后再试。", 409);
  const answer = field(form, "value", 500, "记录", selected.type !== "boolean");
  if (selected.type === "number" && !/^[+-]?\d{1,9}(?:\.\d{1,4})?$/.test(answer)) {
    throw new InputError("请填写有效数值，最多 4 位小数。");
  }
  return call(proof, { p_action: "record", p_task: task, p_request: request, p_day: day, p_value: answer || null });
}
