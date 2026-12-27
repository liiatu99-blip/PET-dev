// 由可信运行环境单次调用。无公网触发入口，无常驻定时器，不输出投递地址或密钥。
import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { deliverBatch, pushConfig } from "@/lib/care/push";
import type { Database } from "@/types/database";

async function send() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const vapidDetails = pushConfig();
  if (!url || !key || !vapidDetails) throw new Error("缺少推送配置。");
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const result = await deliverBatch(db, (target) => sendNotification(target, "PET", {
    TTL: 180, timeout: 5000, urgency: "normal", vapidDetails,
  }));
  console.log(`服务已接收 ${result.sent} 条，移除 ${result.gone} 台失效设备，待重试 ${result.retry} 条。`);
  if (result.retry) process.exitCode = 1;
}

send().catch(() => {
  console.error("提醒任务未完成，请检查数据库连接、迁移和推送密钥。");
  process.exitCode = 1;
});
