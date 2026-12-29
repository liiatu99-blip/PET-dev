import { readAccount } from "@/lib/account";
import { checkDay } from "@/lib/care/data";
import { shanghaiTime } from "@/lib/care/plan";
import { familyData } from "@/lib/pets/data";
import { checkSupplies } from "@/lib/supplies/data";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const account = await readAccount();
    if (!account?.membership) return new Response(null, { status: account ? 403 : 401, headers });
    const { day, time } = shanghaiTime(new Date());
    const check = new URL(request.url).searchParams.get("view") === "supplies" ? checkSupplies : checkDay;
    const stamp = await check(await familyData(), day);
    return Response.json({ stamp, day, time }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
