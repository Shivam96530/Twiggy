import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { withMcpClient } from "@/lib/mcp/client";
import { CommerceError, isClearYes } from "@/lib/services/policy";
import { runLocalConcierge } from "@/lib/agent/local";
import type { AgentOutcome, AgentStreamEvent } from "@/lib/agent/protocol";
import type { conversations } from "@/db/schema";
import type { Identity } from "@/lib/types";

export function confirmationGate(message: string, clickedConfirm: boolean, pendingConfirmationId: string | null): boolean {
  return !!pendingConfirmationId && (isClearYes(message) || clickedConfirm);
}
export function gatedMcpClient(client: Client, message: string, clickedConfirm: boolean, pendingId: string | null): Client {
  const canPlace = confirmationGate(message, clickedConfirm, pendingId);
  let previewedThisTurn = false, placementAttempted = false;
  return { callTool: async (input: { name: string; arguments?: Record<string, unknown> }) => {
    if (input.name === "preview_order") previewedThisTurn = true;
    if (input.name === "place_order") {
      if (!canPlace || previewedThisTurn || placementAttempted) throw new CommerceError("HUMAN_CONFIRMATION_REQUIRED", "A clear, separate human confirmation is required before ordering.", "Review your preview and say yes in a new turn, or click Confirm order.");
      if (input.arguments?.confirmation_id !== pendingId) throw new CommerceError("CONFIRMATION_MISMATCH", "This confirmation does not match your pending preview.", "Review the current order preview.");
      placementAttempted = true;
    }
    return client.callTool(input);
  } } as unknown as Client;
}
export async function runGenie(identity: Identity, origin: string, conversation: typeof conversations.$inferSelect, message: string, clickedConfirm: boolean, emit: (event: AgentStreamEvent) => void): Promise<AgentOutcome> {
  const allowed = confirmationGate(message, clickedConfirm, conversation.context.pendingConfirmationId);
  return withMcpClient(identity.token, origin, client => runLocalConcierge(identity, gatedMcpClient(client, message, clickedConfirm, conversation.context.pendingConfirmationId), conversation, message, allowed, emit), conversation.id);
}
