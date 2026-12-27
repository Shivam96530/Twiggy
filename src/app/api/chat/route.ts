import { requireIdentity, assertSameOrigin, absoluteOrigin, apiError } from "@/lib/http";
import { chatInputSchema } from "@/lib/types";
import { appendMessage, getConversation, saveContext } from "@/lib/agent/memory";
import { runGenie } from "@/lib/agent/engine";
import { sseEvent, type AgentStreamEvent } from "@/lib/agent/protocol";
import { rateLimit } from "@/lib/auth";
import { CommerceError, toolError } from "@/lib/services/policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const input = chatInputSchema.parse(await request.json());
    const identity = await requireIdentity(request);
    await rateLimit(`chat:${identity.user.id}`, 60, 60000);
    const conversation = await getConversation(identity.user.id, input.conversationId);
    const origin = absoluteOrigin(request);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: AgentStreamEvent) => { try { controller.enqueue(encoder.encode(sseEvent(event))); } catch { /* Client disconnected. */ } };
        try {
          await appendMessage(conversation.id, { role: "user", content: input.message });
          const clickedConfirm = input.confirm === true && input.action === "confirm";
          const outcome = await runGenie(identity, origin, conversation, input.message, clickedConfirm, send);
          const message = await appendMessage(conversation.id, { role: "assistant", content: outcome.content, dishes: outcome.dishes, trace: outcome.trace, order: outcome.order });
          await saveContext(conversation.id, outcome.context);
          send({ type: "usage", usage: outcome.usage });
          const words = outcome.content.match(/\S+\s*/g) ?? [outcome.content];
          for (const word of words) { send({ type: "delta", text: word }); await new Promise(resolve => setTimeout(resolve, 9)); }
          send({ type: "result", message });
        } catch (error) {
          const details = toolError(error);
          const content = error instanceof CommerceError ? `${details.message} ${details.suggestion}` : "I couldn’t finish that request safely. Your cart has not been ordered. Please try again.";
          const message = await appendMessage(conversation.id, { role: "assistant", content });
          send({ type: "delta", text: content }); send({ type: "result", message });
        } finally { controller.close(); }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no", "X-Genie-Conversation-Id": conversation.id } });
  } catch (error) { return apiError(error); }
}
