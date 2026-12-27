import { readAccount } from "@/lib/account";
import { parseDevice, pushConfig } from "@/lib/care/push";
import { isId } from "@/lib/pets/model";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => respond({ error: "暂时无法核对系统通知，请稍后再试。" }, 503);
const time = /^([01]\d|2[0-3]):[0-5]\d$/;

async function manage(request?: Request) {
  try {
    const [account, db] = await Promise.all([readAccount(), createClient()]);
    if (!db || !account?.membership) return respond({ error: "请登录并加入家庭。" }, 401);
    const config = pushConfig();
    if (!config || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return request ? unavailable() : respond({ active: false, publicKey: null });
    }
    const claims = (await db.auth.getClaims()).data?.claims;
    const session = claims?.session_id;
    if (claims?.sub !== account.userId || typeof session !== "string" || !isId(session)) return unavailable();
    const settings = request ? await request.json().catch(() => null) : { action: "status" };
    if (!settings || !["status", "on", "off"].includes(settings.action)) return respond({ error: "请重新设置提醒。" }, 400);
    const device = settings.action === "on" && parseDevice(settings.subscription);
    if (settings.action === "on" && (!device || typeof settings.start !== "string" || typeof settings.end !== "string" ||
      !time.test(settings.start) || !time.test(settings.end) || settings.start === settings.end)) {
      return respond({ error: "请检查设备支持情况和免打扰时段。" }, 400);
    }
    const { data, error } = await createAdminClient().rpc("pet_reminder_device", {
      p_user: account.userId, p_home: account.membership.households.id, p_session: session, p_action: settings.action,
      ...(device ? { ...device, p_start: settings.start, p_end: settings.end } : {}),
    });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return unavailable();
    return respond({ active: data.active === true, start: data.start, end: data.end, publicKey: config.publicKey });
  } catch { return unavailable(); }
}

export function GET() {
  return manage();
}

export function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || ![`https://${host}`, `http://${host}`].includes(origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return respond({ error: "请从照护页设置提醒。" }, 403);
  }
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 4096) return respond({ error: "无法识别通知设置。" }, 400);
  return manage(request);
}
