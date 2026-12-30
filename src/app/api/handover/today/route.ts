import { readAccount } from "@/lib/account";
import { summarizeToday } from "@/lib/handover/summary";
import { isId } from "@/lib/pets/model";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const failed = (status: number) => new Response(null, { status, headers });
  try {
    const account = await readAccount();
    if (!account) return failed(401);
    const home = account.membership?.households.id;
    if (!home || account.membership?.role !== "owner" || request.headers.get("x-pet-home") !== home) return failed(403);
    const grant = request.headers.get("x-pet-grant");
    if (!grant || !isId(grant)) return failed(400);
    const db = await createClient();
    if (!db) return failed(503);
    const { data, error } = await db.rpc("handover_today", { p_home: home, p_grant: grant }).single();
    if (error?.code === "42501") return failed(403);
    if (error?.code === "PT409") return failed(410);
    if (error) return failed(503);
    return Response.json(summarizeToday(data), { headers });
  } catch {
    return failed(503);
  }
}
