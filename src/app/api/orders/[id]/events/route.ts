import { requireIdentity, apiError } from '@/lib/http';
import { trackOrder } from '@/lib/services/commerce';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const identity = await requireIdentity(request), { id } = await context.params;
    let order = await trackOrder(identity.user.id, id);
    const encoder = new TextEncoder();
    let interval: ReturnType<typeof setInterval> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const close = () => { if (closed) return; closed = true; if (interval) clearInterval(interval); try { controller.close(); } catch {} };
        request.signal.addEventListener('abort', close, { once: true });
        const send = () => { if (!closed) controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`)); };
        controller.enqueue(encoder.encode(': connected\n\n')); send();
        interval = setInterval(async () => {
          try { order = await trackOrder(identity.user.id, id); send(); }
          catch { if (!closed) { controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: 'Tracking connection ended. Please refresh your workspace.' })}\n\n`)); } close(); }
        }, 2000);
      },
      cancel() { if (interval) clearInterval(interval); },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
  } catch (error) { return apiError(error); }
}
