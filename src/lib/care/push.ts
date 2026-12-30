import type { Database } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PushSubscription } from "web-push";

const providers = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);

// 订阅入口和出站投递分别验证一次。禁止任意主机、端口、重定向目标与用户信息。
export function isPushURL(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || !/^https:\/\/[a-z0-9.-]+\/[\w./~%:=-]+$/.test(value)) return false;
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return providers.has(url.hostname) && url.href === value && url.pathname.length > 1;
}

export function parseDevice(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value as Partial<PushSubscription>;
  if (!isPushURL(endpoint) || typeof keys?.auth !== "string" || typeof keys.p256dh !== "string" ||
    !/^[a-zA-Z0-9_-]{22}$/.test(keys.auth) || !/^[a-zA-Z0-9_-]{87}$/.test(keys.p256dh)) return null;
  return { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth };
}

export function pushConfig() {
  const publicKey = process.env.PET_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.PET_PUSH_PRIVATE_KEY?.trim();
  const subject = process.env.PET_PUSH_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject || !/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject)
    || !/^[a-zA-Z0-9_-]{87}$/.test(publicKey) || !/^[a-zA-Z0-9_-]{43}$/.test(privateKey)) return null;
  return { publicKey, privateKey, subject };
}

type Delivery = Database["public"]["Functions"]["claim_pet_reminders"]["Returns"][number];
type Send = (subscription: PushSubscription) => Promise<unknown>;

export async function deliverOne(item: Delivery, send: Send) {
  const subscription = { endpoint: item.endpoint, keys: { auth: item.auth_secret, p256dh: item.p256dh } };
  if (!parseDevice(subscription)) return "gone";
  try {
    await send(subscription);
    return "sent";
  } catch (error) {
    const code = (error as { statusCode?: number } | null)?.statusCode;
    return code === 410 || code === 404 ? "gone" : "retry";
  }
}

export async function deliverBatch(db: SupabaseClient<Database>, send: Send) {
  const { data, error } = await db.rpc("claim_pet_reminders", {});
  if (!data || error) throw new Error("无法领取待发送提醒。");
  const totals = { sent: 0, gone: 0, retry: 0 };
  // 领取时整批设备已各计一次尝试。等所有组处理完，再向任务入口报告首个错误。
  let failure: PromiseRejectedResult | undefined;
  for (let start = 0; start < data.length; start += 10) {
    const results = await Promise.allSettled(data.slice(start, start + 10).map(async (item) => {
      const result = await deliverOne(item, send);
      totals[result]++;
      if (result === "retry") return;
      const done = await db.rpc("finish_pet_reminder", {
        p_device: item.device, p_slot: item.slot, p_gone: result === "gone",
      });
      if (done.error) throw new Error("无法确认发送结果。");
    }));
    failure ??= results.find((result) => result.status === "rejected");
  }
  if (failure) throw failure.reason;
  return totals;
}
