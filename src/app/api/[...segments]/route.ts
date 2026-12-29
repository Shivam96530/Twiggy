import { NextResponse } from 'next/server';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { carts, users, toolCalls } from '@/db/schema';
import { createIdentity, issueToken, rateLimit, revokeToken, userView, verifyPassword, SESSION_COOKIE } from '@/lib/auth';
import { assertSameOrigin, bearerToken, clientKey, requireIdentity, sessionResponse, withApi } from '@/lib/http';
import { defaultAddress } from '@/lib/catalog';
import { CommerceError, normalizeAllergen } from '@/lib/services/policy';
import { addToCart, cancelOrder, clearCart, getDiscovery, getMenu, getRecommendations, getWorkspace, listOrders, placeOrder, previewOrder, saveProfile, setRestrictions, trackOrder, viewCart } from '@/lib/services/commerce';
import { newConversation } from '@/lib/agent/memory';
import { evalProfileSchema, loginSchema, profileSchema, signupSchema } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
type Context = { params: Promise<{ segments: string[] }> };
const uuid = z.string().uuid();
async function dispatch(request: Request, context: Context): Promise<Response> {
  const { segments: path } = await context.params;
  const route = path.join('/'), method = request.method;
  if (method !== 'GET') assertSameOrigin(request);
  if (route === 'eval/token' && method === 'POST') {
    await rateLimit(`eval:${clientKey(request)}`, 120, 3600000);
    const input = evalProfileSchema.parse(await request.json());
    const address = defaultAddress(input.city);
    const identity = await createIdentity({ name: 'Eval diner', isGuest: true, profile: { name: 'Eval diner', ...address, diet: input.diet, allergens: input.allergens.map(normalizeAllergen), budget: Math.round(input.budget ?? 500) } }, 'eval');
    return NextResponse.json({ token: identity.token });
  }
  if (route === 'auth/guest' && method === 'POST') {
    await rateLimit(`guest:${clientKey(request)}`, 100, 3600000);
    const address = defaultAddress('Bengaluru');
    const identity = await createIdentity({ name: 'Shivam Gupta', isGuest: true, profile: { name: 'Shivam Gupta', ...address, diet: 'veg', allergens: ['peanut'], budget: 500 } });
    const recommendations = await getRecommendations(identity.user.id, 1);
    if (recommendations[0]) {
      try { await addToCart(identity.user.id, { dish_id: recommendations[0].id, quantity: 1, exclude_allergens: [] }); await db.update(carts).set({ starterCart: true }).where(eq(carts.userId, identity.user.id)); } catch { /* Closed restaurants never become a starter order. */ }
    }
    return sessionResponse(identity, request);
  }
  if (route === 'auth/signup' && method === 'POST') {
    await rateLimit(`signup:${clientKey(request)}`, 20, 3600000);
    const input = signupSchema.parse(await request.json());
    defaultAddress(input.profile.city);
    const identity = await createIdentity({ name: input.name, email: input.email, password: input.password, profile: { name: input.name, city: input.profile.city, address: input.profile.address, lat: input.profile.lat, lng: input.profile.lng, diet: input.profile.diet, allergens: input.profile.allergens.map(normalizeAllergen), budget: input.profile.budget } });
    return sessionResponse(identity, request);
  }
  if (route === 'auth/login' && method === 'POST') {
    await rateLimit(`login:${clientKey(request)}`, 30, 900000);
    const input = loginSchema.parse(await request.json());
    const [user] = await db.select().from(users).where(eq(users.email, input.email.toLowerCase().trim())).limit(1);
    if (!user?.passwordHash || !verifyPassword(input.password, user.passwordHash)) throw new CommerceError('INVALID_CREDENTIALS', 'The email or password is not correct.', 'Check your details and try again.');
    return sessionResponse({ user: await userView(user.id), token: await issueToken(user.id) }, request);
  }
  if (route === 'auth/session' && method === 'DELETE') {
    const token = bearerToken(request); if (token) await revokeToken(token);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 }); return response;
  }
  const identity = await requireIdentity(request), userId = identity.user.id;
  if (route === 'auth/me' && method === 'GET') return NextResponse.json({ user: identity.user });
  if (route === 'workspace' && method === 'GET') return NextResponse.json(await getWorkspace(userId));
  if (route === 'profile' && method === 'GET') return NextResponse.json(identity.user.profile);
  if (route === 'profile' && method === 'PUT') return NextResponse.json({ user: await saveProfile(userId, profileSchema.extend({ name: z.string().trim().min(1).max(80) }).parse(await request.json())) });
  if (route === 'tokens' && method === 'POST') { await rateLimit(`token:${userId}`, 10, 86400000); return NextResponse.json({ token: await issueToken(userId, 'api'), note: 'Copy this token now. Only its hash is stored.' }); }
  if (route === 'cart' && method === 'GET') return NextResponse.json(await viewCart(userId));
  if (route === 'cart' && method === 'DELETE') return NextResponse.json(await clearCart(userId));
  if (route === 'cart/add' && method === 'POST') {
    const input = z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(50).default(1), exclude_allergens: z.array(z.string()).default([]), max_total: z.number().min(0).optional() }).parse(await request.json());
    return NextResponse.json(await addToCart(userId, input));
  }
  if (route === 'cart/restrictions' && method === 'POST') {
    const input = z.object({ diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).nullable().optional(), allergens: z.array(z.string()).optional(), maxTotal: z.number().min(0).nullable().optional(), maxEta: z.number().positive().nullable().optional(), maxSpice: z.number().int().min(0).max(5).nullable().optional() }).parse(await request.json());
    await setRestrictions(userId, input); return NextResponse.json(await viewCart(userId));
  }
  if (route === 'restaurants' && method === 'GET') return NextResponse.json(await getDiscovery(userId));
  if (route === 'discovery' && method === 'GET') {
    const url = new URL(request.url); const number = (key: string) => url.searchParams.has(key) ? Number(url.searchParams.get(key)) : undefined;
    return NextResponse.json(await getDiscovery(userId, { query: url.searchParams.get('q') ?? undefined, cuisine: url.searchParams.get('cuisine') ?? undefined, maxPrice: number('maxPrice'), minRating: number('minRating'), restaurantId: url.searchParams.get('restaurantId') ?? undefined }));
  }
  if (path[0] === 'restaurants' && path.length === 2 && method === 'GET') return NextResponse.json(await getMenu(userId, path[1]));
  if (route === 'orders' && method === 'GET') return NextResponse.json({ orders: await listOrders(userId) });
  if (route === 'orders/preview' && method === 'POST') return NextResponse.json(await previewOrder(userId));
  if (route === 'orders/confirm' && method === 'POST') { const input = z.object({ confirmationId: z.string(), confirmed: z.literal(true) }).parse(await request.json()); return NextResponse.json(await placeOrder(userId, input.confirmationId)); }
  if (path[0] === 'orders' && path.length === 2 && method === 'GET') return NextResponse.json(await trackOrder(userId, uuid.parse(path[1])));
  if (path[0] === 'orders' && path.length === 3 && path[2] === 'cancel' && method === 'POST') return NextResponse.json(await cancelOrder(userId, uuid.parse(path[1])));
  if (route === 'conversations/new' && method === 'POST') { const conversation = await newConversation(userId); return NextResponse.json({ conversationId: conversation.id, messages: [] }); }
  if (route === 'trace' && method === 'GET') return NextResponse.json({ calls: await db.select().from(toolCalls).where(eq(toolCalls.userId, userId)).orderBy(desc(toolCalls.createdAt)).limit(100) });
  if (route === 'config' && method === 'GET') return NextResponse.json({ assistantMode: process.env.LLM_API_KEY && process.env.LLM_MODEL ? 'connected' : 'built-in', model: process.env.LLM_MODEL ?? 'Built-in concierge', supportedCities: ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'], supportedAllergens: ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'] });
  throw new CommerceError('NOT_FOUND', 'That API endpoint does not exist.', 'Check the API documentation.');
}
const handler = (request: Request, context: Context) => withApi(req => dispatch(req, context))(request);
export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
