import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { toolInputs, type ToolName } from "@/lib/types";

export async function withMcpClient<T>(token: string, origin: string, callback: (client: Client) => Promise<T>, conversationId?: string): Promise<T> {
  const client = new Client({ name: "genie-web", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", origin), { requestInit: { headers: { Authorization: `Bearer ${token}`, ...(conversationId ? { "x-genie-conversation": conversationId } : {}) } } });
  try { await client.connect(transport); return await callback(client); }
  finally { await client.close(); }
}
export async function callMcpTool(client: Client, name: ToolName, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const args = toolInputs[name].parse(input);
  const result = await client.callTool({ name, arguments: args });
  if (result.structuredContent && typeof result.structuredContent === "object") return result.structuredContent as Record<string, unknown>;
  if (Array.isArray(result.content)) {
    const first = result.content.find(c => c.type === "text");
    if (first && "text" in first) { try { return JSON.parse(String(first.text)); } catch { return { code: "MCP_ERROR", message: String(first.text), suggestion: "Review the action and try again." }; } }
  }
  return { code: "MCP_ERROR", message: "The tool returned an unreadable result.", suggestion: "Please try again." };
}
