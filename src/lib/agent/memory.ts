import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages, type ChatContext } from "@/db/schema";
import { CommerceError } from "@/lib/services/policy";
import type { ChatMessage, DishMatch, OrderView, ToolTrace } from "@/lib/types";

export const emptyContext = (): ChatContext => ({ shownDishes: [], pendingConfirmationId: null, lastOrderId: null, lastRequest: "", clarification: null, highValueAcknowledged: false });
export async function getConversation(userId: string, conversationId?: string) {
  if (conversationId) {
    if (!/^[0-9a-f-]{36}$/i.test(conversationId)) throw new CommerceError("CONVERSATION_NOT_FOUND", "This conversation could not be found.", "Start a new chat.");
    const [found] = await db.select().from(conversations).where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))).limit(1);
    if (!found) throw new CommerceError("CONVERSATION_NOT_FOUND", "This conversation doesn't belong to your workspace.", "Start a new chat.");
    return found;
  }
  const [existing] = await db.select().from(conversations).where(eq(conversations.userId, userId)).orderBy(desc(conversations.updatedAt)).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(conversations).values({ userId, context: emptyContext() }).returning();
  return created;
}
export async function newConversation(userId: string) {
  const old = await db.select().from(conversations).where(eq(conversations.userId, userId));
  for (const c of old) if (c.context.pendingConfirmationId) await db.update(conversations).set({ context: { ...c.context, pendingConfirmationId: null } }).where(eq(conversations.id, c.id));
  const [created] = await db.insert(conversations).values({ userId, context: emptyContext() }).returning();
  return created;
}
export async function saveContext(conversationId: string, context: ChatContext) { await db.update(conversations).set({ context, updatedAt: new Date() }).where(eq(conversations.id, conversationId)); }
export async function appendMessage(conversationId: string, input: { role: "user" | "assistant"; content: string; dishes?: DishMatch[]; trace?: ToolTrace[]; order?: OrderView }) {
  const [message] = await db.insert(messages).values({ conversationId, role: input.role, content: input.content, dishes: input.dishes, trace: input.trace, order: input.order }).returning();
  return { id: message.id, role: message.role, content: message.content, dishes: message.dishes ?? undefined, trace: message.trace ?? undefined, order: message.order ?? undefined, createdAt: message.createdAt.toISOString() } satisfies ChatMessage;
}
export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const rows = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt)).limit(100);
  return rows.map(m => ({ id: m.id, role: m.role, content: m.content, dishes: m.dishes ?? undefined, trace: m.trace ?? undefined, order: m.order ?? undefined, createdAt: m.createdAt.toISOString() }));
}
