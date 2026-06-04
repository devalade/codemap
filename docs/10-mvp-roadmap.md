# MVP Roadmap

Production-grade foundation in phases. Each phase ships usable software; later phases do not require rewriting earlier layers.

## Phase 0 — Foundation (weeks 1–2)

**Goal:** Monorepo, storage, and empty index loop.

| Deliverable | Details |
|-------------|---------|
| Monorepo scaffold | pnpm workspaces, TypeScript strict, vitest |
| SQLite storage | Migrations v1, repositories, WAL |
| Workspace registry | `init`, `index` walk-only (no symbols) |
| CLI skeleton | `init`, `index`, `status`, `doctor` |
| CI | lint, test, typecheck (GitHub Actions) |

**Exit criteria:** `codemap index .` populates `files` table with hashes; status reports counts.

---

## Phase 1 — TypeScript MVP (weeks 3–5)

**Goal:** First real adapter + core MCP tools.

| Deliverable | Details |
|-------------|---------|
| TypeScript adapter | Compiler API: symbols, imports, refs, calls |
| Incremental indexer | Debounced watcher, per-file transactions |
| Graph engine | File + call BFS, SQL fallbacks |
| MCP server | `get_task_context`, `search_code`, `get_symbol`, `get_definition`, `get_references`, `codemap_status` |
| Context composer v1 | FTS seeds + graph expansion + budget packer |
| CLI | `context`, `search`, `mcp`, `watch` |

**Exit criteria:** Agent on 10k-file TS repo gets <15 file context pack for sample tasks in <300ms P95.

---

## Phase 2 — Multi-language + hardening (weeks 6–9)

| Deliverable | Details |
|-------------|---------|
| Python adapter | Pyright integration |
| Go adapter | go/packages |
| Remaining MCP tools | `get_call_hierarchy`, `get_related_files`, `find_implementation`, `find_dependents` |
| Daemon mode | `codemap daemon`, IPC, shared watcher |
| Doctor/repair | FTS rebuild, orphan cleanup |
| Import closure | TS incremental impact analysis |

**Exit criteria:** 3 languages indexed; incremental save <2s on typical closure.

---

## Phase 3 — Quality + optional AI (weeks 10–12)

| Deliverable | Details |
|-------------|---------|
| Rust adapter | rust-analyzer LSP + regex fallback (done) |
| Agent-written summaries | MCP `set_symbol_summary` + staleness anchors (done) |
| Keyword config | `codemap.keywords.toml` for task expansion |
| Context tuning | Token budget packer + golden tests (14+ fixtures) |
| Docs site | MCP setup for Cursor, Claude Code, Codex |

**Exit criteria:** Measured token reduction vs baseline agent (target 40%+ on benchmark tasks).

---

## Phase 4 — Future (post-MVP)

Not committed to dates:

| Feature | Notes |
|---------|-------|
| Semantic search | Embeddings table + hybrid MCP search (sqlite-vec optional later) |
| Tree-sitter fallback | Structural-only for unsupported langs |
| Java / C# adapters | jdtls, Roslyn |
| Git history awareness | Hot files boost in task context |
| Cross-repo context | Workspace groups |
| Change impact analysis | Diff → affected dependents |
| Agent memory | Session notes stored local-only |
| Team knowledge graph | Export/import index bundles |

---

## Suggested repository structure (implementation)

```
codemapper/
  packages/
    core/
    storage/
    indexer/
    graph/
    context/
    adapter-typescript/
    adapter-python/
    adapter-go/
    mcp-server/
    cli/
  apps/
    codemapd/              # daemon entry
  docs/                    # this design set
  fixtures/                # golden repos per language
  codemap.config.toml.example
```

## Risk register

| Risk | Mitigation |
|------|------------|
| Language server startup slow | Pool per workspace; warm on `watch` |
| SQLite write contention | One writer; WAL; batch transactions |
| Symbol ID churn on edit | `symbol_aliases` + stable hash scheme |
| MCP payload too large | Hard caps + truncation flags |
| Adapter dependency weight | Optional npm packages per adapter |

## Success metrics

| Metric | MVP target |
|--------|------------|
| Index cold start | < 5 min for 50k files TS (parallel 4) |
| Incremental file | P95 < 500 ms |
| `get_task_context` latency | P95 < 200 ms warm |
| Agent token usage | 40–60% reduction on benchmark suite |
| Index correctness | > 95% symbol resolution vs LSP ground truth on fixtures |

## Immediate next implementation steps

1. Initialize pnpm monorepo with `packages/storage` migrations.
2. Implement file walker + `files` table upsert.
3. Build TypeScript adapter emitting `NormalizedEvent`.
4. Wire orchestrator + incremental delete/insert per file.
5. Ship `codemap mcp` with `get_task_context` end-to-end.

---

## Decision log (ADR placeholders)

| ADR | Decision |
|-----|----------|
| ADR-001 | SQLite local-only for MVP |
| ADR-002 | TypeScript runtime for server + first adapter |
| ADR-003 | Normalized event stream from adapters |
| ADR-004 | `get_task_context` as primary MCP surface |
| ADR-005 | Summaries are agent-written via MCP; CodeMap never generates text |

| ADR-005 detail | [docs/adr/005-agent-summaries.md](adr/005-agent-summaries.md) |
