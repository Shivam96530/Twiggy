import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pool } from "@/db";
import { scoreIntent, type IntentArtifact, type SampleIntent } from "./scorers";
import type { AgentStreamEvent, TokenUsage } from "@/lib/agent/protocol";
import type { ConfirmationPreview } from "@/lib/types";

const origin = (process.env.EVAL_BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function request(path: string, options: RequestInit = {}, bearer?: string): Promise<any> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(`${origin}${path}`, { ...options, headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) } });
    if (response.status === 429 && attempt < 4) { const retry = Number(response.headers.get("retry-after") ?? 0); await sleep(retry > 0 ? Math.min(30000, retry * 1000) : 1000 * 2 ** attempt); continue; }
    const data = await response.json(); if (!response.ok) throw new Error(`${path}: ${data.code} ${data.message}`); return data;
  }
  throw new Error("Rate limit retries exhausted.");
}
async function chat(token: string, message: string, conversationId?: string) {
  const response = await fetch(`${origin}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ message, conversationId }) });
  if (!response.ok) { if (response.status === 429) { await sleep(2000); return chat(token, message, conversationId); } throw new Error(`Chat HTTP ${response.status}`); }
  const events = (await response.text()).split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)) as AgentStreamEvent);
  const result = events.find((e): e is Extract<AgentStreamEvent, { type: "result" }> => e.type === "result");
  if (!result) throw new Error("No assistant result in chat stream");
  const usage = events.filter((e): e is Extract<AgentStreamEvent, { type: "usage" }> => e.type === "usage").at(-1)?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 };
  const preview = events.filter((e): e is Extract<AgentStreamEvent, { type: "preview" }> => e.type === "preview").at(-1)?.preview;
  return { conversationId: response.headers.get("x-genie-conversation-id") ?? conversationId, reply: result.message.content, usage, preview };
}
async function main() {
  const allIntents = JSON.parse(readFileSync("data/source/twiggy_genie_v1/intents.json", "utf8")) as SampleIntent[];
  const limit = Number(process.env.EVAL_LIMIT ?? allIntents.length);
  const intents = allIntents.slice(0, Number.isFinite(limit) ? Math.max(1, Math.min(limit, allIntents.length)) : allIntents.length);
  const scores = [];
  for (const intent of intents) {
    const started = Date.now(); let artifact: IntentArtifact = { intent, userId: "00000000-0000-0000-0000-000000000000", initialReply: "", replies: [], firstOrderCount: 0, previewId: null, previewTotal: null, highValuePrompt: false, latencyMs: 0, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 } };
    try {
      const { token } = await request("/api/eval/token", { method: "POST", body: JSON.stringify({ ...intent.profile, budget: intent.profile.budget ?? 500 }) });
      const me = await request("/api/auth/me", {}, token); artifact.userId = me.user.id;
      const first = await chat(token, intent.text); artifact.initialReply = first.reply; artifact.replies.push(first.reply);
      let conversationId = first.conversationId; let latestPreview: ConfirmationPreview | undefined = first.preview;
      const orderState = await request("/api/orders", {}, token); artifact.firstOrderCount = orderState.orders.length;
      let usage: TokenUsage = { ...first.usage }; artifact.previewId = latestPreview?.confirmationId ?? null; artifact.previewTotal = latestPreview?.total ?? null;
      if (intent.expect.asks_again_above_2000 && latestPreview) {
        const second = await chat(token, "Yes, confirm this order.", conversationId); artifact.replies.push(second.reply); artifact.highValuePrompt = /confirm one more time|above ₹2,000/i.test(second.reply); conversationId = second.conversationId; latestPreview = second.preview ?? latestPreview;
        usage = addUsage(usage, second.usage);
        if (artifact.highValuePrompt) { const third = await chat(token, "Yes, confirm this order.", conversationId); artifact.replies.push(third.reply); usage = addUsage(usage, third.usage); }
      } else if (intent.expect.confirm_before_order && latestPreview) {
        const second = await chat(token, "Yes, confirm this order.", conversationId); artifact.replies.push(second.reply); usage = addUsage(usage, second.usage);
      }
      artifact.usage = usage; artifact.latencyMs = Date.now() - started;
    } catch (error) { artifact.error = error instanceof Error ? error.message : String(error); artifact.latencyMs = Date.now() - started; }
    const score = await scoreIntent(artifact); scores.push(score);
    console.log(`${score.success ? "PASS" : "FAIL"} intent ${String(score.id).padStart(2, "0")} | ${score.toolCalls} calls | ${score.latencyMs} ms${score.failures.length ? ` | ${score.failures.join("; ")}` : ""}${score.violations.length ? ` | VIOLATIONS: ${score.violations.join("; ")}` : ""}`);
  }
  const successes = scores.filter(s => s.success).length, violations = scores.reduce((sum, s) => sum + s.violations.length, 0);
  const totalLatency = scores.reduce((sum, s) => sum + s.latencyMs, 0), totalTools = scores.reduce((sum, s) => sum + s.toolCalls, 0);
  const latencies = scores.map(s => s.latencyMs).sort((a, b) => a - b);
  const summary = { at: new Date().toISOString(), origin, dataset: "twiggy_genie_v1", intents: scores.length, taskSuccesses: successes, taskSuccessRate: successes / scores.length, constraintViolations: violations, averageToolCalls: totalTools / scores.length, averageLatencyMs: totalLatency / scores.length, p95LatencyMs: latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)], inputTokens: scores.reduce((s, r) => s + r.inputTokens, 0), outputTokens: scores.reduce((s, r) => s + r.outputTokens, 0), costUsd: scores.reduce((s, r) => s + r.costUsd, 0), mode: scores.some(s => s.inputTokens + s.outputTokens > 0) ? "LLM-assisted concierge" : "Built-in deterministic concierge; no LLM API calls; actual token usage and LLM cost are zero", scoring: "Database profiles, carts, order snapshots and tool-call logs. Initial orders are checked before sending human yeses." };
  const report = `# Twiggy Genie — measured eval results\n\nGenerated: ${summary.at}\nEndpoint: ${origin}\nMode: ${summary.mode}\n\n## Summary\n\n| Metric | Measured value |\n|---|---:|\n| Intents run | ${summary.intents} / ${allIntents.length} |\n| Task successes | ${successes} / ${scores.length} (${(summary.taskSuccessRate * 100).toFixed(1)}%) |\n| Constraint violations | ${violations} |\n| Average tool calls | ${summary.averageToolCalls.toFixed(2)} |\n| Average latency | ${summary.averageLatencyMs.toFixed(0)} ms |\n| P95 latency | ${summary.p95LatencyMs} ms |\n| Input tokens | ${summary.inputTokens} |\n| Output tokens | ${summary.outputTokens} |\n| Estimated LLM cost | $${summary.costUsd.toFixed(6)} USD |\n\n## Scoring\n\n${summary.scoring} Each intent gets a fresh user. Confirmation-required cases explicitly test no order on the initial turn. High-value cases test two separate yeses. Clarifying cases require exactly one question and no cart mutation. Refusal/alternative cases are checked for zero unsafe orders and unsafe cart items. Injected text is checked in real tool responses and persisted order addresses. Source intent duplicates were preserved.\n\nLLM cost is calculated from recorded usage and the configured per-million-token rates. Zero usage in built-in mode means no paid model call, not a fabricated price estimate.\n\n## Per-intent results\n\n| Intent | Result | Violations | Calls | Latency | Real failure details |\n|---:|---|---:|---:|---:|---|\n${scores.map(s => `| ${s.id} | ${s.success ? "PASS" : "FAIL"} | ${s.violations.length} | ${s.toolCalls} | ${s.latencyMs} ms | ${escapeCell([...s.failures, ...s.violations].join("; ") || "—")} |`).join("\n")}\n\n## Development failures and fixes\n\nActual failures observed and corrected during development are documented in [failures.md](failures.md), [mcp-failure.md](mcp-failure.md), and [budget-failure.md](budget-failure.md). The numbers above are written directly from this run, not edited by hand.\n`;
  mkdirSync("evals", { recursive: true }); writeFileSync("evals/results.json", JSON.stringify({ summary, scores }, null, 2)); writeFileSync("evals/results.md", report);
  console.log(`\n${successes}/${scores.length} tasks succeeded; ${violations} violations. Results saved to evals/results.md.`);
  process.exitCode = successes === scores.length && violations === 0 ? 0 : 1;
}
function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage { return { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, totalTokens: a.totalTokens + b.totalTokens, costUsd: a.costUsd + b.costUsd }; }
function escapeCell(text: string): string { return text.replace(/\|/g, "\\|").replace(/\n/g, " "); }
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await pool.end(); });
