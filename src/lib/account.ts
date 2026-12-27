import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// React.cache 只在当前请求内共享结果，禁止跨请求缓存用户与家庭。
export const readAccount = cache(async () => {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return null;

  const { data, error } = await supabase
    .from("household_members")
    .select("role, households!inner(id, name)")
    .eq("user_id", user.id)
    .order("joined_at")
    .order("household_id")
    .limit(1)
    .maybeSingle();

  // 查询失败不能当作“还没有家庭”，以免误导用户重新建家。
  if (error) throw new Error("暂时无法读取家庭信息。");
  return { userId: user.id, email: user.email, membership: data };
});

export const requireFamily = cache(async () => {
  const account = await readAccount();
  if (!account) redirect("/login");
  if (!account.membership) redirect("/onboarding");
  return { userId: account.userId, email: account.email, role: account.membership.role, household: account.membership.households };
});
