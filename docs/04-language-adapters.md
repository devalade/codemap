# Language Adapter Architecture

## Design goal

Every language-specific analyzer produces the **same normalized facts**, regardless of whether implementation uses TypeScript Compiler API, Pyright, gopls, rust-analyzer, jdtls, or Roslyn.

## Adapter interface

```typescript
interface LanguageAdapter {
  readonly id: string;           // e.g. "typescript", "python"
  readonly version: string;      // adapter semver
  readonly capabilities: AdapterCapabilities;

  /** Cheap probe: can this adapter own this file? */
  canAnalyze(ctx: AnalyzeContext): Promise<boolean>;

  /** Full analysis for one file; yields normalized events. */
  analyzeFile(ctx: AnalyzeContext): AsyncIterable<NormalizedEvent>;

  /** Optional: project-wide pass (tsconfig, go.mod, etc.) */
  analyzeProject?(ctx: ProjectContext): AsyncIterable<NormalizedEvent>;

  /** Shutdown language server / compiler instance. */
  dispose(): Promise<void>;
}

interface AdapterCapabilities {
  symbols: boolean;
  types: boolean;
  imports: boolean;
  exports: boolean;
  references: boolean;
  callHierarchy: boolean;
  findImplementations: boolean;
  incremental: boolean;  // file-scoped re-analysis without full project
}
```

## Normalized schema (canonical types)

### Symbol

```typescript
interface SymbolRecord {
  id: string;              // stable: hash(workspace, file, kind, name, span)
  kind: SymbolKind;        // function | method | class | interface | type | variable | enum | module | ...
  name: string;
  qualifiedName: string;   // module-scoped
  fileId: string;
  span: SourceSpan;        // start line/col, end line/col
  signature?: string;      // normalized display
  visibility?: 'public' | 'private' | 'protected' | 'internal';
  metadata?: Record<string, unknown>;  // language-specific, JSON-serializable
}

type SymbolKind =
  | 'file' | 'module' | 'namespace' | 'class' | 'interface' | 'type'
  | 'enum' | 'function' | 'method' | 'property' | 'field' | 'variable'
  | 'constant' | 'parameter' | 'macro' | 'unknown';
```

### Definition

```typescript
interface DefinitionRecord {
  symbolId: string;
  fileId: string;
  span: SourceSpan;
  isAlias: boolean;
}
```

### Reference

```typescript
interface ReferenceRecord {
  fromSymbolId?: string;   // enclosing symbol if known
  fromFileId: string;
  fromSpan: SourceSpan;
  toSymbolId: string;      // resolved target
  kind: 'read' | 'write' | 'call' | 'import' | 'type' | 'unknown';
}
```

### Import / Export

```typescript
interface ImportRecord {
  fileId: string;
  span: SourceSpan;
  resolvedPath?: string;   // workspace-relative if resolvable
  moduleSpecifier: string;
  symbols?: string[];      // named imports
  isTypeOnly?: boolean;
}

interface ExportRecord {
  fileId: string;
  symbolId: string;
  exportName: string;
  isReExport: boolean;
}
```

### Call relationship

```typescript
interface CallEdge {
  callerSymbolId: string;
  calleeSymbolId?: string;  // null if unresolved external
  calleeName: string;       // fallback for fuzzy linking
  fileId: string;
  span: SourceSpan;
}
```

### Dependency relationship

```typescript
interface DependencyEdge {
  fromFileId: string;
  toFileId?: string;
  toModule: string;         // logical module id
  kind: 'import' | 'require' | 'dynamic' | 'inherit' | 'implement' | 'package';
}
```

### Normalized events (streaming)

Adapters emit discriminated union events for the orchestrator to batch-insert:

```typescript
type NormalizedEvent =
  | { type: 'symbol'; data: SymbolRecord }
  | { type: 'definition'; data: DefinitionRecord }
  | { type: 'reference'; data: ReferenceRecord }
  | { type: 'import'; data: ImportRecord }
  | { type: 'export'; data: ExportRecord }
  | { type: 'call'; data: CallEdge }
  | { type: 'dependency'; data: DependencyEdge }
  | { type: 'diagnostic'; data: { fileId: string; message: string; severity: string } };
```

## Adapter registry

```typescript
interface AdapterRegistry {
  register(adapter: LanguageAdapter): void;
  resolve(filePath: string, projectHints: ProjectHints): LanguageAdapter[];
}
```

Resolution order:

1. Explicit config override (`adapters.typescript.paths`)
2. Project manifest (`tsconfig.json` → TS adapter)
3. Extension / content sniffing
4. Fallback: **structural adapter** (Tree-sitter or regex imports only)

## Per-language implementation notes

| Language | Primary tool | Project context | Incremental |
|----------|--------------|-----------------|-------------|
| TypeScript / JS | `typescript` programmatic API | `tsconfig.json`, solution-style refs | Per-file + project service |
| Python | **Pyright LSP** (symbols) + stdlib AST (imports); AST-only fallback | `pyproject.toml`, venv | Per-file via langserver session |
| Go | **go/packages** via `extract` helper; regex fallback | `go.mod` | `go run` per batch when `go` on PATH |
| Rust | **rust-analyzer** LSP for symbols; regex for `use` | `Cargo.toml` | Per-batch langserver when `rust-analyzer` on PATH |
| Java | jdtls | Maven/Gradle | module graph |
| C# | Roslyn | `.sln` / `.csproj` | project load |

Each adapter runs as a **child process or in-process library** with a timeout and memory cap. Long-lived language servers are pooled per workspace to amortize startup.

## Stable symbol IDs

```
symbol_id = blake3(
  workspace_id +
  file_path_normalized +
  kind +
  qualified_name +
  span_start_byte  // disambiguate overloads
)
```

Re-indexing the same logical symbol at the same location preserves IDs when content hash of symbol body is unchanged; span shifts trigger ID migration table (`symbol_aliases`).

## Conflict resolution

When two adapters claim one file:

- Prefer higher **capability score** (references + callHierarchy > imports-only).
- Config `adapters.precedence = ["typescript", "tree-sitter"]`.

## Testing adapters

Golden-file fixtures per language:

- Input: small repo snapshot
- Expected: normalized event JSON (sorted, stable IDs with fixed workspace seed)

## Packaging

```
packages/
  adapter-typescript/
  adapter-python/
  adapter-go/
  core/                    # interfaces + orchestrator
```

Adapters are dynamically loaded from `codemap.config.toml` `[adapters]` section for optional installs.
