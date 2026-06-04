export type WorkspaceStatus = "idle" | "indexing" | "stale" | "error";

export type AnalysisStatus = "pending" | "ok" | "error" | "skipped";

export type SymbolKind =
  | "file"
  | "module"
  | "namespace"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "function"
  | "method"
  | "property"
  | "field"
  | "variable"
  | "constant"
  | "parameter"
  | "macro"
  | "unknown";

export type ReferenceKind = "read" | "write" | "call" | "import" | "type" | "unknown";

export type DependencyKind = "import" | "require" | "dynamic" | "inherit" | "implement" | "package";

export interface SourceSpan {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  startByte?: number;
  endByte?: number;
}

export interface Workspace {
  id: string;
  rootPath: string;
  name: string | null;
  status: WorkspaceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: string;
  workspaceId: string;
  path: string;
  language: string | null;
  contentHash: string;
  sizeBytes: number;
  mtimeNs: number;
  indexedAt: string | null;
  analysisStatus: AnalysisStatus;
  analysisError: string | null;
}

export interface SymbolRecord {
  id: string;
  workspaceId: string;
  fileId: string;
  kind: SymbolKind;
  name: string;
  qualifiedName: string;
  span: SourceSpan;
  signature: string | null;
  visibility: string | null;
  contentHash: string | null;
  metadata?: Record<string, unknown>;
}

export interface TursoConnectionConfig {
  /** libSQL URL: file:.codemap/index.db, libsql://..., or :memory: */
  url: string;
  authToken?: string;
  /** Remote URL for embedded replica sync */
  syncUrl?: string;
  syncToken?: string;
  syncIntervalMs?: number;
}

export interface CodeMapConfig {
  workspace?: { name?: string };
  database?: TursoConnectionConfig;
  index?: {
    debounceMs?: number;
    maxClosureFiles?: number;
    batchSize?: number;
    skipUnchangedHash?: boolean;
  };
}

export interface ImportRecord {
  id: string;
  fileId: string;
  moduleSpecifier: string;
  resolvedFileId: string | null;
  startLine: number;
  startCol: number;
  isTypeOnly: boolean;
}

export interface FileDependencyRecord {
  id: string;
  workspaceId: string;
  fromFileId: string;
  toFileId: string | null;
  toModule: string;
  kind: string;
}

export interface CallEdgeInput {
  id: string;
  workspaceId: string;
  callerSymbolId: string;
  calleeSymbolId: string | null;
  calleeName: string;
  fileId: string;
  startLine: number;
  startCol: number;
}

export interface SymbolRelationInput {
  id: string;
  workspaceId: string;
  fromSymbolId: string;
  toSymbolId: string;
  kind: "implements" | "extends" | "inherits";
}

export type NormalizedEvent =
  | { type: "symbol"; data: SymbolRecord }
  | { type: "import"; data: ImportRecord }
  | { type: "dependency"; data: FileDependencyRecord }
  | { type: "diagnostic"; data: { fileId: string; message: string; severity: string } };

export interface ScanProgress {
  done: number;
  total: number;
  currentPath?: string;
}

export interface WorkspaceStatusReport {
  workspace: Workspace;
  filesTotal: number;
  filesIndexed: number;
  filesPending: number;
  filesError: number;
  queueDepth: number;
  lastIndexedAt: string | null;
  dbUrl: string;
}
