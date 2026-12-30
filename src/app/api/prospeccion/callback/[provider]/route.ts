import { NextRequest, NextResponse } from "next/server";
import { ownerId } from "@/lib/sdr/auth";
import { complete, cookieName, validProvider } from "@/lib/sdr/oauth";
import { origin } from "@/lib/sdr/types";

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const owner = await ownerId();
  if (!owner || !validProvider(provider)) return new NextResponse(null, { status: 403 });
  const key = cookieName(provider);
  const q = request.nextUrl.searchParams;
  let ok = false;
  try {
    ok = await complete(owner, provider, q.get("state"), request.cookies.get(key)?.value, q.get("code"));
  } catch {
    /* Return a fixed message, never leak a callback code, token or provider response. */
  }
  const dest = new URL("/dashboard/prospeccion", origin);
  dest.searchParams.set("cuenta", ok ? provider : "error");
  const response = NextResponse.redirect(dest, 303);
  response.cookies.set(key, "", {
    path: "/api/prospeccion/callback/" + provider,
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
  });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
