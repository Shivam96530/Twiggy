import type { CartView, ChatMessage, ConfirmationPreview, OrderView, ToolError, ToolTrace } from "@/lib/types";
export type AgentStreamEvent =
  | { type: "status"; label: string }
  | { type: "tool"; trace: ToolTrace }
  | { type: "delta"; text: string }
  | { type: "cart"; cart: CartView }
  | { type: "preview"; preview: ConfirmationPreview }
  | { type: "order"; order: OrderView }
  | { type: "usage"; usage: TokenUsage }
  | { type: "result"; message: ChatMessage }
  | { type: "error"; error: ToolError };
export interface TokenUsage { inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number }
export interface AgentOutcome {
  content: string; dishes?: ChatMessage["dishes"]; order?: OrderView; context: import("@/db/schema").ChatContext;
  cart: CartView; preview?: ConfirmationPreview; trace: ToolTrace[]; usage: TokenUsage; mode: "built-in" | "connected";
}
export const noUsage = (): TokenUsage => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 });
export function sseEvent(event: AgentStreamEvent): string { return `data: ${JSON.stringify(event)}\n\n`; }
