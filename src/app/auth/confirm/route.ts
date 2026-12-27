import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const supabase = await createClient({ writable: true });
  let verified = false;

  if (supabase && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
  } else if (supabase && tokenHash && (type === "email" || type === "signup")) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    verified = !error;
  }

  // 不接受外部跳转目标，不把验证码带入跳转地址。
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: verified ? "/" : "/login?confirm=failed",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
