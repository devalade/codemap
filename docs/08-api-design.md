# Internal API Design

Programmatic API for CLI, MCP handlers, daemon, and future IDE extensions. TypeScript-first; gRPC optional later.

## Package layout

```
packages/core          # domain types, graph, composer
packages/storage       # SQLite repositories
packages/indexer       # orchestrator + queue
packages/mcp-server    # thin MCP adapter
packages/cli           # commander CLI
```

## Service boundaries

```mermaid
flowchart TB
  API[CodeMapClient facade]
  API --> WS[WorkspaceService]
  API --> IX[IndexService]
  API --> GR[GraphService]
  API --> SR[SearchService]
  API --> CTX[ContextService]
  API --> SUM[AgentSummaryStore]
  WS --> ST[(Storage)]
  IX --> ST
  GR --> ST
  SR --> ST
  CTX --> GR
  CTX --> SR
  SUM --> ST
```

## `CodeMapClient` facade

```typescript
interface CodeMapClient {
  workspace: WorkspaceService;
  index: IndexService;
  graph: GraphService;
  search: SearchService;
  context: ContextService;
  summaries: AgentSummaryStore;
}

interface CodeMapClientOptions {
  dbPath?: string;           // default: <root>/.codemap/index.db
  configPath?: string;
  readonly?: boolean;
}
```

## WorkspaceService

```typescript
interface WorkspaceService {
  register(rootPath: string): Promise<Workspace>;
  get(rootPath: string): Promise<Workspace | null>;
  list(): Promise<Workspace[]>;
  status(rootPath: string): Promise<WorkspaceStatus>;
  close(rootPath: string): Promise<void>;
}

interface WorkspaceStatus {
  id: string;
  rootPath: string;
  status: 'idle' | 'indexing' | 'stale' | 'error';
  filesTotal: number;
  filesIndexed: number;
  filesPending: number;
  filesError: number;
  queueDepth: number;
  lastIndexedAt: string | null;
  graphVersion: number;
  adapters: { id: string; version: string; healthy: boolean }[];
}
```

## IndexService

```typescript
interface IndexService {
  fullScan(rootPath: string, opts?: ScanOptions): Promise<ScanResult>;
  indexFiles(rootPath: string, paths: string[]): Promise<void>;
  enqueue(job: IndexJob): Promise<string>;
  waitForJob(jobId: string, timeoutMs?: number): Promise<JobResult>;
  watch(rootPath: string, enabled: boolean): Promise<void>;
}

interface ScanOptions {
  force?: boolean;       // ignore content hash
  parallelism?: number;
  onProgress?: (p: ScanProgress) => void;
}
```

## GraphService

```typescript
interface GraphService {
  fileDependencies(fileId: string, depth: number): Promise<string[]>;
  fileDependents(fileId: string, depth: number): Promise<string[]>;
  callHierarchy(symbolId: string, opts: CallHierarchyOptions): Promise<CallTree>;
  findImplementations(symbolId: string): Promise<SymbolRecord[]>;
  findDependents(symbolId: string, depth: number): Promise<SymbolRecord[]>;
  snapshot(workspaceId: string): Promise<GraphSnapshot>;
}
```

## SearchService

```typescript
interface SearchService {
  searchSymbols(query: SearchQuery): Promise<SearchHit[]>;
  resolveSymbol(name: string, opts?: { file?: string }): Promise<SymbolRecord | null>;
  findReferences(symbolId: string, limit?: number): Promise<ReferenceRecord[]>;
  getDefinition(opts: DefinitionQuery): Promise<DefinitionRecord | null>;
}

interface SearchQuery {
  text: string;
  kinds?: SymbolKind[];
  limit?: number;
  workspaceId: string;
}
```

## ContextService

```typescript
interface ContextService {
  getTaskContext(task: string, opts: TaskContextOptions): Promise<TaskContextResult>;
  getRelatedFiles(path: string, opts: RelatedFilesOptions): Promise<RelatedFilesResult>;
}
```

## AgentSummaryStore (agent-written only)

CodeMap never calls an LLM. The agent writes summaries; this store persists and serves them.

```typescript
interface AgentSummaryStore {
  get(symbolId: string): Promise<AgentSummary | null>;
  set(symbolId: string, text: string, anchor: { contentHash: string; source?: string }): Promise<AgentSummary>;
  delete(symbolId: string): Promise<boolean>;
}

interface AgentSummary {
  text: string;
  source: string;
  updatedAt: string;
  contentHash: string | null;
  stale: boolean;  // true when anchor !== current symbol source hash
}
```

Implemented in `packages/context/src/agent-summaries.ts` and `SummaryRepository` in storage. MCP: `set_symbol_summary`, `delete_symbol_summary`; reads via `get_symbol` and `get_task_context({ includeSummaries: true })`.

## Storage repository pattern

```typescript
interface SymbolRepository {
  upsertBatch(symbols: SymbolRecord[]): Promise<void>;
  deleteByFile(fileId: string): Promise<void>;
  findByQualifiedName(workspaceId: string, qname: string): Promise<SymbolRecord[]>;
  ftsSearch(workspaceId: string, query: string, limit: number): Promise<SearchHit[]>;
}
```

Repositories hide SQL; migrations in `packages/storage/migrations/`.

## Events (daemon / embed)

```typescript
type CodeMapEvent =
  | { type: 'index.progress'; workspaceId: string; done: number; total: number }
  | { type: 'index.complete'; workspaceId: string }
  | { type: 'workspace.stale'; workspaceId: string }
  | { type: 'file.error'; path: string; message: string };

interface EventBus {
  subscribe(fn: (e: CodeMapEvent) => void): () => void;
}
```

## IPC: CLI ↔ daemon

Unix socket JSON-RPC (newline-delimited):

```json
{ "method": "workspace.status", "params": { "root": "/path" }, "id": 1 }
```

Methods mirror `CodeMapClient` public methods. MCP can attach to same daemon for single index process.

## Error types

```typescript
class CodeMapError extends Error {
  code: 'WORKSPACE_NOT_FOUND' | 'NOT_INDEXED' | 'AMBIGUOUS_SYMBOL' | ...;
  details?: unknown;
}
```

## Versioning

- API semver in package exports.
- DB schema independent (migrations).
- MCP tool schemas versioned with `inputSchema.$id` URLs for documentation.

## Testing strategy

- **Unit:** ranker, query expansion, packer with fixtures.
- **Integration:** temp repo → index → context snapshot golden files.
- **Contract:** MCP tool JSON Schema validation tests.
