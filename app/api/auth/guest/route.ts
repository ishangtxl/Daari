/**
 * POST /api/auth/guest
 *
 * Signs someone in as a guest, with a new random id, and sends them on to `next`. Available when
 * Google sign-in is not set up, or when GUEST_SIGNIN=on, so the app can be tried with no keys.
 */

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSessionToken, guestSignInEnabled, setSessionCookie } from "@/lib/auth";
import { safeNext } from "@/lib/postings";
import { fail, rateAllowed } from "@/lib/server/route";

export async function POST(req: Request) {
  if (!guestSignInEnabled()) return fail("guest_signin_off", 404);
  if (!rateAllowed("guest", req, 10)) return fail("too_many_requests", 429);
  const form = await req.formData().catch(() => null);
  await setSessionCookie(await createSessionToken({ sub: randomUUID(), provider: "guest" }));
  // 303, so the browser follows with a GET. A relative Location keeps whatever host the person used.
  return new NextResponse(null, { status: 303, headers: { Location: safeNext(String(form?.get("next") ?? "")) } });
}
