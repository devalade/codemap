# Dependency Graph Implementation

## Graph layers

CodeMap maintains three complementary graphs:

| Layer | Nodes | Edges | Use |
|-------|-------|-------|-----|
| **File graph** | Files | import/require/inherit | Related files, impact analysis |
| **Symbol graph** | Symbols | references, calls | Navigation, task context |
| **Module graph** | Package/module keys | aggregated imports | Workspace overview |

## In-memory representation

```typescript
interface GraphSnapshot {
  workspaceId: string;
  version: number;  // bumped on each merge transaction

  // Adjacency lists (file level)
  fileOut: Map<string, Set<string>>;   // fileId -> deps
  fileIn: Map<string, Set<string>>;    // reverse

  // Symbol level (sparse, loaded on demand)
  callOut: Map<string, Set<string>>;
  callIn: Map<string, Set<string>>;
}
```

**Snapshot cache:** LRU keyed by `workspaceId`, invalidated on `version++`. MCP hot paths load file graph only; symbol call graph paged from SQL.

## Building file graph

Sources (merged):

1. `imports.resolved_file_id`
2. `file_dependencies`
3. Adapter-emitted `DependencyEdge`

Algorithm per indexed file `F`:

```
for each import I in F:
  resolve(I.module_specifier) -> T (file or external)
  insert edge F -> T (kind=import)
  if external: insert module node in workspace_edges
```

Resolution rules (TypeScript example):

- Follow `paths` in `tsconfig`
- Mark unresolved as `to_file_id = NULL`, `to_module = specifier`

## Call graph

Stored in `call_edges`. Unresolved callees indexed by `callee_name` for fuzzy linking after later indexes.

**Linking pass (async, low priority):**

```
for edge with callee_symbol_id IS NULL:
  candidates = symbols WHERE name = callee_name AND kind IN (function, method)
  if |candidates| = 1: UPDATE edge SET callee_symbol_id
```

## Traversal APIs (internal)

```typescript
interface GraphEngine {
  // File graph
  dependents(fileId: string, depth: number): string[];
  dependencies(fileId: string, depth: number): string[];
  shortestPath(from: string, to: string): string[] | null;

  // Symbol graph
  callers(symbolId: string, depth: number): SymbolRef[];
  callees(symbolId: string, depth: number): SymbolRef[];

  // Module graph
  moduleNeighbors(moduleKey: string): { importers: string[]; imported: string[] };
}
```

### BFS limits

- Default `depth = 3` for MCP tools (prevent explosion).
- Cycle-safe visited sets.
- Max nodes returned: **200** (truncate with `truncated: true`).

## Impact analysis

When file `F` changes:

```
impact = dependents(F, depth=∞) ∩ indexed_files
```

Used for:

- Incremental closure planning
- `get_task_context` warnings (`impactedModules`)

## Strongly connected components (optional Phase 2)

Detect circular import clusters for warnings in task context:

```
SCC > size 3 -> warning: circular dependency cluster [files...]
```

## Persistence vs compute

| Query | Source |
|-------|--------|
| Direct imports of file | SQL `file_dependencies` |
| Transitive deps | BFS on cached `fileOut` |
| Call hierarchy | SQL recursive CTE or in-memory BFS |
| PageRank / centrality | Precompute `workspace_edges.weight` nightly (future) |

### SQL: transitive importers (depth-limited)

```sql
WITH RECURSIVE importers(file_id, depth) AS (
  SELECT :file_id, 0
  UNION ALL
  SELECT fd.from_file_id, i.depth + 1
  FROM file_dependencies fd
  JOIN importers i ON fd.to_file_id = i.file_id
  WHERE i.depth < :max_depth
)
SELECT DISTINCT file_id, depth FROM importers WHERE depth > 0;
```

## External dependencies

Third-party modules stored as synthetic nodes:

```
node_id = "module:" + specifier
edge: file -> module (no to_file_id)
```

Excluded from “related files” unless config `include.node_modules = true`.

## Consistency guarantees

- Edges referencing deleted files CASCADE delete.
- Unresolved imports remain as module-only edges—never dangling `to_file_id`.
- Graph `version` monotonic; MCP responses include `graphVersion` for agent cache coherence.

## Visualization (CLI future)

`codemap graph --file src/auth.ts --depth 2 --format dot` exports subgraph for debugging—not MVP blocker.
