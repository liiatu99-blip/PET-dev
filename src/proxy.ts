import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { getPublicConfig } from "@/lib/supabase/config";

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/handover/")) return NextResponse.next();
  const config = getPublicConfig();
  if (!config) return NextResponse.next();

  // 将刷新后的会话同步给当前服务端请求和下一次浏览器请求。
  let response = NextResponse.next({ request });
  const supabase = createServerClient<Database>(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(updates, headers) {
        for (const { name, value } of updates) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of updates) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|pet-(?:192|512)\\.png|pet-sw\\.js|manifest\\.webmanifest|icon\\.png|apple-icon\\.png|pet-[a-z]+\\.webp|friends/[a-z-]+\\.webp|breeds/[a-z]{1,2}[0-9]+(?:-pose)?\\.webp).*)"],
};
