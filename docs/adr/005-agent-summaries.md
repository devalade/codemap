# ADR-005: Agent-written symbol summaries

## Status

Accepted — implemented (migration `005_summaries.sql`, MCP v0.4.0).

## Context

Agents repeatedly re-read the same symbols across tasks. We want durable, workspace-local notes without CodeMap calling an LLM or generating heuristic text.

## Decision

1. **CodeMap never generates summary text.** No OpenAI integration, no heuristic fallback, no background summary jobs.
2. **Agents write** via MCP `set_symbol_summary` after reading source (`get_symbol`, snippets, or the repo).
3. **CodeMap stores** in `summaries` (Turso/libSQL) keyed by `symbol_id`.
4. **Staleness** is detected at read time: compare stored `content_hash` anchor to the current symbol source anchor; expose `stale: true` so the agent can refresh.
5. **Reads** via `get_symbol` (`include_summary`) and `get_task_context` (`include_summaries`).

## Consequences

- Summaries improve over time as agents explore a codebase — a form of shared local memory per workspace.
- Token savings come from agents reusing their own prior notes, not from CodeMap summarizing.
- No API keys or network egress for summaries.
- Agents must opt in to writing; empty `summaries` table is valid.

## Alternatives considered

| Alternative | Why rejected |
|-------------|--------------|
| Lazy LLM summaries inside CodeMap | Couples product to providers; duplicates agent capability |
| Heuristic auto-summaries | Low quality; still not agent-authored |
| Upfront summary for all symbols | Expensive; most symbols never queried |

## References

- [03-mcp-tools.md](../03-mcp-tools.md) — tool contracts
- [07-task-context.md](../07-task-context.md) — `include_summaries`
- [02-database-schema.md](../02-database-schema.md) — `summaries` table
