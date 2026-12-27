import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateToken, rateLimit } from "@/lib/auth";
import { bearerToken, clientKey } from "@/lib/http";
import { createMcpServer } from "@/lib/mcp/server";
import { CommerceError, toolError } from "@/lib/services/policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id", "Access-Control-Expose-Headers": "Mcp-Session-Id" };
export async function POST(request: Request): Promise<Response> {
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
    const identity = await authenticateToken(token);
    await rateLimit(`mcp:${identity.user.id}:${clientKey(request)}`, 600, 60000);
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 262144) return Response.json({ code: "PAYLOAD_TOO_LARGE", message: "MCP request is too large.", suggestion: "Send a request smaller than 256 KB." }, { status: 413, headers: cors });
    const parsedBody: unknown = await request.json();
    const conversationId = request.headers.get("x-genie-conversation") ?? undefined;
    const server = createMcpServer(identity, conversationId && /^[0-9a-f-]{36}$/i.test(conversationId) ? conversationId : undefined);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, keepAliveMs: 0 });
    await server.connect(transport);
    try {
      const response = await transport.handleRequest(request, { parsedBody, authInfo: { token, clientId: identity.user.id, scopes: ["genie:order"], extra: { userId: identity.user.id } } });
      const headers = new Headers(response.headers);
      Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } finally { await server.close(); }
  } catch (error) {
    const details = toolError(error);
    return Response.json(details, { status: details.code === "AUTH_REQUIRED" || details.code === "INVALID_TOKEN" ? 401 : details.code === "RATE_LIMITED" ? 429 : 400, headers: { ...cors, "WWW-Authenticate": 'Bearer realm="Twiggy Genie"' } });
  }
}
export function GET() { return Response.json({ code: "METHOD_NOT_ALLOWED", message: "This MCP endpoint uses stateless Streamable HTTP POST.", suggestion: "Configure your MCP client for Streamable HTTP with a bearer token." }, { status: 405, headers: { ...cors, Allow: "POST, OPTIONS" } }); }
export const DELETE = GET;
export function OPTIONS() { return new Response(null, { status: 204, headers: cors }); }
