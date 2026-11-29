/**
 * Signed session cookies. Google sign-in and guest sign-in both end by writing the same HttpOnly
 * cookie, `daari_session`, which the proxy checks on every request.
 */

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { cookies, headers } from "next/headers";

export const SESSION_COOKIE = "daari_session";
// Only tokens made for sessions are accepted as sessions, even if another token shares the secret.
const AUDIENCE = "daari-session";
export const SESSION_TTL = Number(process.env.SESSION_TTL_SECONDS ?? 2592000); // 30 days

type SessionClaims = {
  sub: string; // Google subject ID, or a random ID for a guest
  name?: string;
  provider: "phone" | "google" | "guest";
};

export type SessionPayload = JWTPayload & SessionClaims;

/**
 * Google sign-in stays hidden until GOOGLE_SIGNIN=on, because Google rejects the sign-in
 * until this site's callback address is added to the OAuth client in Google Cloud.
 */
export function googleSignInEnabled(): boolean {
  const env = process.env;
  return env.GOOGLE_SIGNIN === "on" && Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI);
}

/**
 * Guest sign-in needs no keys, so the app can be tried without setting anything up. It is on
 * whenever Google sign-in is not set up, and can be turned on beside Google with GUEST_SIGNIN=on.
 */
export function guestSignInEnabled(): boolean {
  return process.env.GUEST_SIGNIN === "on" || !googleSignInEnabled();
}

let generatedSecret: string | null = null;

/**
 * AUTH_SECRET when it is set. Without it, a random secret is made once and kept beside the
 * database, so the app starts with no .env and sessions still last across restarts.
 */
function authSecret(): Uint8Array {
  const raw = process.env.AUTH_SECRET;
  if (raw && raw.length >= 32) return new TextEncoder().encode(raw);
  generatedSecret ??= storedSecret();
  return new TextEncoder().encode(generatedSecret);
}

function storedSecret(): string {
  const dir = process.env.DATABASE_PATH ? path.dirname(process.env.DATABASE_PATH) : path.join(process.cwd(), ".data");
  const file = path.join(dir, "auth-secret");
  try {
    const saved = readFileSync(file, "utf8").trim();
    if (saved.length >= 32) return saved;
  } catch {
    // Not made yet.
  }
  const secret = randomBytes(32).toString("hex");
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export async function createSessionToken(payload: SessionClaims): Promise<string> {
  const secret = authSecret();
  return new SignJWT(payload as JWTPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL}s`)
    .sign(secret);
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  const secret = authSecret();
  try {
    const { payload } = await jwtVerify(token, secret, { audience: AUDIENCE, algorithms: ["HS256"] });
    return payload as SessionPayload;
  } catch {
    return null;
  }
}

/** Read and verify the session cookie. Returns null if absent or invalid. */
export async function getSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? verifySessionToken(token) : null;
}

/**
 * Whether cookies should be marked Secure: yes behind HTTPS, no when the app is opened over plain
 * HTTP, such as a Docker container on localhost:3000, where a browser would drop a Secure cookie.
 */
export async function secureCookies(): Promise<boolean> {
  return secureRequest(await headers());
}

/** The same check, for code that has the request's headers in hand, such as the proxy. */
export function secureRequest(requestHeaders: Headers): boolean {
  const forwarded = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return (process.env.APP_BASE_URL ?? "").startsWith("https://");
}

/** Write the session cookie (call from route handlers). */
export async function setSessionCookie(sessionToken: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: await secureCookies(),
    path: "/",
    maxAge: SESSION_TTL,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
