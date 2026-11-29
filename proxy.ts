/**
 * Everything needs a signed-in session except the sign-in page and the routes that sign you in.
 * Pages without a session go to /login, and API calls get a 401, so bots cannot spend API credits.
 * When Google sign-in is not set up, a page visit without a session becomes a guest session
 * instead, so the app opens straight onto its main screen with no keys.
 */

import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_TTL, createSessionToken, googleSignInEnabled, secureRequest, verifySessionToken } from "@/lib/auth";

const PUBLIC_PREFIXES = ["/login", "/api/auth/"];

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && (await verifySessionToken(token))) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  if (!googleSignInEnabled()) {
    const guest = await createSessionToken({ sub: crypto.randomUUID(), provider: "guest" });
    // The page being rendered now sees the session too, not just the requests after it.
    const forwarded = new Headers(req.headers);
    const others = (req.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).filter((part) => part && !part.startsWith(`${SESSION_COOKIE}=`));
    forwarded.set("cookie", [...others, `${SESSION_COOKIE}=${guest}`].join("; "));
    const res = NextResponse.next({ request: { headers: forwarded } });
    res.cookies.set(SESSION_COOKIE, guest, { httpOnly: true, sameSite: "lax", secure: secureRequest(req.headers), path: "/", maxAge: SESSION_TTL });
    return res;
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  // Come back to the page that was asked for, such as a job someone shared, once signed in.
  if (pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${req.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}
