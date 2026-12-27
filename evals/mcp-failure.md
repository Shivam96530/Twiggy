# Real MCP integration failure

## 2026-12-24 — First official SDK client menu call

The first live smoke run passed health, bearer authentication, and eight-tool discovery, then failed when reading `menu.dishes` because the result was undefined.

The actual SDK client response was:

`MCP error -32602: Output validation error: Invalid structured content for tool get_menu: Invalid input: expected string, received undefined at code / message / suggestion`

**Cause:** the tool output schema spread the required fields of the error object into successful results. This contradicted the intended success/error contract.

**Fix:** declare error fields as optional in every MCP output schema. Successful results contain their typed payload without error fields; structured failures contain `code`, `message`, and `suggestion`. No business rule was relaxed. The official client smoke run was repeated after rebuilding the server.
