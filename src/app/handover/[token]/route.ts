import { NextResponse } from "next/server";
import { exchange, privateHeaders } from "@/lib/handover/server";
import { InputError } from "@/lib/pets/input";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const result = await exchange((await params).token);
    const response = new NextResponse(null, { status: 303, headers: {
      ...privateHeaders, Location: "/handover/session/" + result.scope,
    } });
    response.cookies.set(result.name, result.value, {
      path: "/handover", httpOnly: true, sameSite: "lax", expires: result.expires,
      secure: new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
    });
    return response;
  } catch (error) {
    return new NextResponse(null, { status: 303, headers: {
      ...privateHeaders, Location: error instanceof InputError ? "/handover/closed" : "/handover/unavailable",
    } });
  }
}
