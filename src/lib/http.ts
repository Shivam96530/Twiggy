import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { authenticateToken, SESSION_COOKIE } from "@/lib/auth";
import { CommerceError, toolError } from "@/lib/services/policy";
import type { Identity } from "@/lib/types";

export function bearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.match(/^Bearer\s+/i)) return authorization.replace(/^Bearer\s+/i, "").trim();
  const cookie = request.headers.get("cookie")?.split(";").map(c => c.trim()).find(c => c.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1)) : null;
}
export async function requireIdentity(request: Request): Promise<Identity> {
  const token = bearerToken(request);
  if (!token) throw new CommerceError("AUTH_REQUIRED", "Please sign in to your Genie workspace.", "Continue with a guest workspace or sign in.");
  return authenticateToken(token);
}
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("authorization")) return;
  const originHost = new URL(origin).host;
  const allowedHosts = [new URL(request.url).host, request.headers.get("host"), request.headers.get("x-forwarded-host"), process.env.APP_URL ? new URL(process.env.APP_URL).host : null];
  if (!allowedHosts.includes(originHost)) throw new CommerceError("CROSS_ORIGIN", "This request did not come from your Genie workspace.", "Open Genie directly and try again.");
}
export function clientKey(request: Request): string { return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? "local"; }
export function apiError(error: unknown, status?: number): NextResponse {
  const details = error instanceof ZodError ? { code: "VALIDATION_ERROR", message: error.issues[0]?.message ?? "Invalid request.", suggestion: "Check the request fields and try again." } : toolError(error);
  const codeStatus: Record<string, number> = { AUTH_REQUIRED: 401, INVALID_TOKEN: 401, INVALID_CREDENTIALS: 401, USER_NOT_FOUND: 401, FORBIDDEN: 403, CROSS_ORIGIN: 403, RATE_LIMITED: 429, NOT_FOUND: 404, CITY_UNSUPPORTED: 400, VALIDATION_ERROR: 400 };
  return NextResponse.json(details, { status: status ?? codeStatus[details.code] ?? 400, headers: details.code === "RATE_LIMITED" ? { "Retry-After": "3600" } : undefined });
}
export function withApi(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => { try { return await handler(request); } catch (error) { return apiError(error); } };
}
export function sessionResponse(identity: Identity, request: Request): NextResponse {
  const response = NextResponse.json({ user: identity.user, authenticated: !identity.user.isGuest });
  const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  response.cookies.set(SESSION_COOKIE, identity.token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
  return response;
}
export function absoluteOrigin(request: Request): string {
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost && /^[a-zA-Z0-9.\-:\[\]]+$/.test(forwardedHost)) { url.host = forwardedHost; url.protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : url.protocol; }
  return url.origin;
}
