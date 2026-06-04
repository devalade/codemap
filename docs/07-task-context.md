# Task-Context Retrieval Algorithm

`get_task_context` is the core product surface. It converts a **natural-language task** into a **bounded, ranked context pack** without sending the whole repository.

## Overview

```mermaid
flowchart LR
  T[Task string] --> P[Parse and expand query]
  P --> S1[Seed retrieval]
  S1 --> S2[Graph expansion]
  S2 --> R[Rank and dedupe]
  R --> B[Budget packer]
  B --> O[JSON response]
```

## Phase 1: Query understanding

### 1.1 Lexical extraction

From task text, extract:

- **Identifiers:** camelCase, snake_case, dotted names (`UserService`, `password_reset`)
- **Path-like tokens:** `src/auth/`, `.tsx`, file names mentioned explicitly
- **Domain keywords:** map via optional `codemap.keywords.toml` (e.g. "password reset" → `auth`, `reset`, `forgot`)

No LLM required in MVP—rules + FTS.

### 1.2 Query expansion

Build search query set `Q`:

```
Q = { tokens } ∪ { stemmed tokens } ∪ { keyword expansions } ∪ { quoted phrases }
```

## Phase 2: Seed retrieval

Parallel retrieval channels; each returns `(entity, score, channel)`:

| Channel | Source | Default weight |
|---------|--------|----------------|
| **Symbol FTS** | `symbol_fts` MATCH | 1.0 |
| **Path match** | `files.path` LIKE | 0.9 |
| **Recent hotspot** | symbols with high in-degree in call graph | 0.3 |
| **Git touched** (Phase 2) | files in last N commits matching task | 0.7 |

**Seed score formula (per symbol s):**

```
seed(s) = Σ_channel (weight_c * normalize(score_c))
```

Take top **K_seed = 40** symbols and top **K_file = 20** files.

## Phase 3: Graph expansion

From seed set `S` (implemented in `packages/context/src/graph-expand.ts`):

1. Top FTS symbol hits (up to 8) seed the expansion.
2. BFS **callers** and **callees** via `call_edges` up to `depth=2` (boost scores into file/symbol ranking).
3. Import-graph neighbors remain in the response `graph` slice (file-level).
3. BFS **file dependents** (who imports seed files) depth 1—surfaces impact for "change X" tasks.
4. If task mentions "implement", "add", "new": boost **interfaces** and types with many implementations.

**Expansion score:**

```
graph_score(n) = seed_score(n) + Σ_{edge e to n} (edge_weight * parent_score * decay^hop)
```

Cap expanded set at **120** nodes.

## Phase 4: Pattern detection

Heuristic templates (MVP):

| Pattern | Detection | Output |
|---------|-----------|--------|
| **Route handler** | symbols in paths matching `routes/`, `@Controller` metadata | "Existing route pattern in …" |
| **Repository / service** | class name suffixes `Service`, `Repository` | Layering hint |
| **Test mirror** | `foo.ts` → `foo.test.ts` exists | "Tests live in …" |
| **Config entry** | imports of `config`, env modules | "Configuration via …" |

Patterns are short human-readable strings—no extra LLM.

## Phase 5: Warnings

Generate `warnings[]` when:

| Code | Condition |
|------|-----------|
| `STALE_INDEX` | workspace.status = stale |
| `HIGH_FANOUT` | expanded symbol has > 30 dependents |
| `CIRCULAR_IMPORT` | SCC contains seed file (Phase 2) |
| `MULTIPLE_IMPLEMENTATIONS` | interface has > 5 implementors—agent must pick |
| `UNINDEXED_FILES` | seeds reference `analysis_error` files |

Example task: **"Add password reset"**

Warnings might include:

- `HIGH_FANOUT`: `UserService` used across 12 modules
- Files impacted: `auth/`, `email/`, `routes/`

## Phase 6: Rank and dedupe

**Final score** for candidate file `f`:

```
final(f) =
  0.45 * max_{s ∈ symbols(f)} graph_score(s)
+ 0.25 * path_match(task, f)
+ 0.15 * dependency_proximity(f, seeds)
+ 0.10 * pattern_boost(f)
+ 0.05 * recency_boost(f)
```

Deduplicate symbols sharing same `qualified_name` (keep highest).

## Phase 7: Budget packer

Inputs: `max_files`, `max_symbols`, `token_budget` (optional).

Greedy knapsack:

1. Sort files by `final(f)` descending.
2. Add files until `max_files` or token budget exhausted.
3. Fill symbols from those files + top orphan symbols.
4. Snippets: read disk for selected files; extract symbol spans ± context lines; clamp `max_snippet_lines`.

**Token estimate:**

```
tokens ≈ chars / 4 + symbols * 20 + graph_edges * 5
```

Stop adding when estimate > `token_budget` (default 8000 if unset).

## Phase 8: Graph slice

Include minimal subgraph for included files:

- All edges between selected files (import + call if both endpoints in set).
- Mark `truncated` if expansion hit limits.

## Pseudocode

```typescript
async function getTaskContext(task: string, opts: TaskContextOptions): Promise<TaskContextResult> {
  const Q = expandQuery(task);
  const seeds = await multiChannelSearch(Q, opts.workspace);
  const expanded = graphExpand(seeds, { callDepth: 2, fileDepth: 1 });
  const patterns = detectPatterns(expanded, task);
  const warnings = buildWarnings(expanded, opts.workspace);
  const rankedFiles = rankFiles(expanded, task, patterns);
  const packed = packBudget(rankedFiles, expanded.symbols, opts);
  const graph = sliceGraph(packed.files, opts.workspace);
  return composeResponse(task, packed, patterns, warnings, graph);
}
```

## Example output shape (abbreviated)

Task: `"Add password reset"`

```json
{
  "files": [
    { "path": "src/auth/password.ts", "score": 0.92, "reason": "symbol match: resetPassword" },
    { "path": "src/routes/auth.ts", "score": 0.81, "reason": "route pattern + imports password module" },
    { "path": "src/email/templates/reset.tsx", "score": 0.74, "reason": "dependent of auth flow" }
  ],
  "symbols": [
    {
      "qualifiedName": "auth.resetPassword",
      "kind": "function",
      "file": "src/auth/password.ts",
      "score": 0.95,
      "reason": "FTS + call graph hub",
      "summary": { "text": "Validates token, updates hash.", "stale": false, "updatedAt": "2026-06-04T12:00:00Z" }
    }
  ],
  "patterns": [
    { "title": "Express route registration", "description": "POST routes registered in src/routes/auth.ts", "file": "src/routes/auth.ts" }
  ],
  "warnings": [
    { "code": "HIGH_FANOUT", "message": "UserService has 28 dependents", "files": ["src/users/service.ts"] }
  ]
}
```

## Agent-written summaries (optional)

When `include_summaries: true`, attach stored notes from the `summaries` table for ranked symbols. These are **written by the agent** via MCP `set_symbol_summary`, not generated by CodeMap.

Recommended agent workflow:

1. `get_task_context` or `get_symbol` — retrieve symbols and snippets.
2. Agent reads source and forms a short summary.
3. `set_symbol_summary` — persist for future tasks in the same workspace.
4. On later reads, check `summary.stale` and refresh after edits.

## Quality loop (post-MVP)

- Log which files agents open after `get_task_context` (opt-in telemetry locally).
- Tune weights where pack missed subsequently opened files.

## Performance target

- P95 latency **< 200 ms** on warm index, 50k symbols (FTS + cached graph).
- Cold FTS: **< 800 ms**
