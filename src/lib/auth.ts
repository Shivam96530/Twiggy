import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, profiles, apiTokens, rateLimits } from "@/db/schema";
import { defaultAddress, ensureSeeded } from "@/lib/catalog";
import { CommerceError } from "@/lib/services/policy";
import { profileSchema, type Profile, type Identity, type UserView } from "@/lib/types";

export const SESSION_COOKIE = "genie_session";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password: string, hash: string): boolean {
  try {
    const [salt, key] = hash.split(":");
    const actual = scryptSync(password, salt, 64), expected = Buffer.from(key, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}
export async function issueToken(userId: string, kind: "session" | "api" | "eval" = "session"): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + (kind === "session" ? 30 * 86400 : 90 * 86400) * 1000);
  await db.insert(apiTokens).values({ hash: hashToken(token), userId, kind, expiresAt });
  return token;
}
export async function userView(userId: string): Promise<UserView> {
  const [row] = await db.select({ user: users, profile: profiles }).from(users).innerJoin(profiles, eq(users.id, profiles.userId)).where(eq(users.id, userId)).limit(1);
  if (!row) throw new CommerceError("USER_NOT_FOUND", "Your workspace could not be found.", "Sign in to continue.");
  return { id: row.user.id, name: row.user.name, email: row.user.email, isGuest: row.user.isGuest, profile: { name: row.user.name, city: row.profile.city, address: row.profile.address, lat: row.profile.lat, lng: row.profile.lng, diet: row.profile.diet, allergens: row.profile.allergens, budget: row.profile.budget } };
}
export async function createUser(input: { name: string; email?: string; password?: string; isGuest?: boolean; profile: Profile }): Promise<UserView> {
  await ensureSeeded();
  const profile = profileSchema.parse(input.profile);
  defaultAddress(profile.city);
  const email = input.email?.toLowerCase().trim() ?? `guest-${randomBytes(12).toString("hex")}@workspace.local`;
  const [user] = await db.insert(users).values({ name: input.name, email, passwordHash: input.password ? hashPassword(input.password) : null, isGuest: input.isGuest ?? false }).returning();
  await db.insert(profiles).values({ userId: user.id, address: profile.address, lat: profile.lat, lng: profile.lng, city: profile.city, diet: profile.diet, allergens: profile.allergens.map(a => a.toLowerCase()), budget: Math.round(profile.budget) });
  return userView(user.id);
}
export async function createIdentity(input: Parameters<typeof createUser>[0], kind: "session" | "api" | "eval" = "session"): Promise<Identity> {
  const user = await createUser(input);
  return { user, token: await issueToken(user.id, kind) };
}
export async function authenticateToken(token: string): Promise<Identity> {
  if (!token || token.length > 200) throw new CommerceError("AUTH_REQUIRED", "A valid bearer token is required.", "Sign in or create an eval token with POST /api/eval/token.");
  const [record] = await db.select().from(apiTokens).where(and(eq(apiTokens.hash, hashToken(token)), gt(apiTokens.expiresAt, new Date()))).limit(1);
  if (!record) throw new CommerceError("INVALID_TOKEN", "This session or bearer token is invalid or expired.", "Sign in again, or request a fresh test token.");
  return { user: await userView(record.userId), token };
}
export async function createEvalUser(input: { diet: Profile["diet"]; allergens: string[]; city: string; budget?: number }): Promise<Identity> {
  const address = defaultAddress(input.city);
  return createIdentity({ name: "Eval diner", isGuest: true, profile: { ...address, name: "Eval diner", diet: input.diet, allergens: input.allergens.map(a => a.toLowerCase()), budget: Math.round(input.budget ?? 500) } }, "eval");
}
export async function revokeToken(token: string): Promise<void> { await db.delete(apiTokens).where(eq(apiTokens.hash, hashToken(token))); }
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const now = new Date();
  const reset = new Date(now.getTime() + windowMs);
  const [row] = await db.insert(rateLimits).values({ key: hashToken(key), count: 1, resetsAt: reset }).onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`case when ${rateLimits.resetsAt} < ${now} then 1 else ${rateLimits.count} + 1 end`, resetsAt: sql`case when ${rateLimits.resetsAt} < ${now} then ${reset} else ${rateLimits.resetsAt} end` } }).returning();
  if (row.count > limit) throw new CommerceError("RATE_LIMITED", "Too many requests. Please wait a moment before trying again.", "Please retry after the current rate-limit window.");
}
