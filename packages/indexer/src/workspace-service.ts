import { resolve } from "node:path";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { codemapDir, workspaceId, fileId, type Workspace, type ScanProgress } from "@codemap/core";
import type { CodeMapDatabase } from "@codemap/storage";
import { openDatabase } from "@codemap/storage";
import { loadIgnoreRules } from "./ignore.js";
import { walkRepository, walkPaths } from "./walker.js";
import { runLanguageAnalysis } from "./analyze-pipeline.js";
import type { FileRecord } from "@codemap/core";

export interface InitResult {
  workspace: Workspace;
  dbUrl: string;
  configPath: string;
}

export interface ScanOptions {
  force?: boolean;
  onProgress?: (p: ScanProgress) => void;
}

export interface ScanResult {
  filesDiscovered: number;
  filesUpserted: number;
  filesRemoved: number;
  skippedUnchanged: number;
  symbolsWritten: number;
  importsWritten: number;
  analysisErrors: number;
  callsWritten: number;
  embeddingsIndexed: number;
}

export class WorkspaceService {
  private db: CodeMapDatabase | null = null;

  constructor(private readonly rootPath: string) {
    this.rootPath = resolve(rootPath);
  }

  async init(name?: string): Promise<InitResult> {
    const dir = codemapDir(this.rootPath);
    mkdirSync(dir, { recursive: true });

    const configPath = `${dir}/config.toml`;
    if (!existsSync(configPath)) {
      writeFileSync(
        configPath,
        `# CodeMap workspace config\n[workspace]\nname = "${name ?? "default"}"\n\n[database]\n# Local Turso/libSQL file (default)\n# url = "file:.codemap/index.db"\n# Remote Turso:\n# url = "libsql://your-db.turso.io"\n# authToken = env:TURSO_AUTH_TOKEN\n`,
      );
    }

    this.db = await openDatabase(this.rootPath);
    const now = new Date().toISOString();
    const ws: Workspace = {
      id: workspaceId(this.rootPath),
      rootPath: this.rootPath,
      name: name ?? null,
      status: "idle",
      createdAt: now,
      updatedAt: now,
    };
    await this.db.workspaces.upsert(ws);

    return { workspace: ws, dbUrl: this.db.url, configPath };
  }

  async getDatabase(): Promise<CodeMapDatabase> {
    if (!this.db) {
      this.db = await openDatabase(this.rootPath);
    }
    return this.db;
  }

  /** Re-index specific repository-relative paths without pruning the file table. */
  async scanPaths(paths: string[], opts: ScanOptions = {}): Promise<ScanResult> {
    if (paths.length === 0) return this.fullScan(opts);

    const db = await this.getDatabase();
    const wsId = workspaceId(this.rootPath);

    let workspace = await db.workspaces.findByRoot(this.rootPath);
    if (!workspace) {
      const init = await this.init();
      workspace = init.workspace;
    }

    await db.workspaces.setStatus(wsId, "indexing");

    const ig = loadIgnoreRules(this.rootPath);
    const walked = walkPaths(this.rootPath, ig, paths);
    const changedPaths = new Set<string>();
    let filesUpserted = 0;
    let skippedUnchanged = 0;
    const now = new Date().toISOString();
    const batch: FileRecord[] = [];
    const BATCH = 32;
    const relPaths = walked.map((w) => w.path);

    for (let i = 0; i < walked.length; i++) {
      const w = walked[i]!;
      opts.onProgress?.({ done: i, total: walked.length, currentPath: w.path });

      const id = fileId(wsId, w.path);
      if (!opts.force) {
        const existing = await db.files.findByPath(wsId, w.path);
        if (
          existing &&
          existing.contentHash === w.contentHash &&
          existing.analysisStatus === "ok"
        ) {
          skippedUnchanged++;
          continue;
        }
      }

      changedPaths.add(w.path);
      batch.push({
        id,
        workspaceId: wsId,
        path: w.path,
        language: w.language,
        contentHash: w.contentHash,
        sizeBytes: w.sizeBytes,
        mtimeNs: w.mtimeNs,
        indexedAt: now,
        analysisStatus: "ok",
        analysisError: null,
      });

      if (batch.length >= BATCH) {
        await db.files.upsertBatch(batch);
        filesUpserted += batch.length;
        batch.length = 0;
      }
    }

    if (batch.length > 0) {
      await db.files.upsertBatch(batch);
      filesUpserted += batch.length;
    }

    opts.onProgress?.({ done: walked.length, total: walked.length, currentPath: "analyzing..." });
    const analyzeStats = await runLanguageAnalysis(
      db,
      this.rootPath,
      relPaths,
      opts.force ? undefined : changedPaths,
    );

    await db.workspaces.setLastFullScan(wsId, now);

    return {
      filesDiscovered: walked.length,
      filesUpserted,
      filesRemoved: 0,
      skippedUnchanged,
      symbolsWritten: analyzeStats.symbolsWritten,
      importsWritten: analyzeStats.importsWritten,
      analysisErrors: analyzeStats.errors,
      callsWritten: analyzeStats.callsWritten,
      embeddingsIndexed: analyzeStats.embeddingsIndexed,
    };
  }

  async fullScan(opts: ScanOptions = {}): Promise<ScanResult> {
    const db = await this.getDatabase();
    const wsId = workspaceId(this.rootPath);

    let workspace = await db.workspaces.findByRoot(this.rootPath);
    if (!workspace) {
      const init = await this.init();
      workspace = init.workspace;
    }

    await db.workspaces.setStatus(wsId, "indexing");

    const ig = loadIgnoreRules(this.rootPath);
    const walked = walkRepository(this.rootPath, ig);
    const keepPaths = new Set<string>();
    const allPaths: string[] = [];
    const changedPaths = new Set<string>();
    let filesUpserted = 0;
    let skippedUnchanged = 0;
    const now = new Date().toISOString();
    const batch: FileRecord[] = [];
    const BATCH = 32;

    for (let i = 0; i < walked.length; i++) {
      const w = walked[i]!;
      keepPaths.add(w.path);
      allPaths.push(w.path);
      opts.onProgress?.({ done: i, total: walked.length, currentPath: w.path });

      const id = fileId(wsId, w.path);
      if (!opts.force) {
        const existing = await db.files.findByPath(wsId, w.path);
        if (
          existing &&
          existing.contentHash === w.contentHash &&
          existing.analysisStatus === "ok"
        ) {
          skippedUnchanged++;
          continue;
        }
      }

      changedPaths.add(w.path);

      batch.push({
        id,
        workspaceId: wsId,
        path: w.path,
        language: w.language,
        contentHash: w.contentHash,
        sizeBytes: w.sizeBytes,
        mtimeNs: w.mtimeNs,
        indexedAt: now,
        analysisStatus: "ok",
        analysisError: null,
      });

      if (batch.length >= BATCH) {
        await db.files.upsertBatch(batch);
        filesUpserted += batch.length;
        batch.length = 0;
      }
    }

    if (batch.length > 0) {
      await db.files.upsertBatch(batch);
      filesUpserted += batch.length;
    }

    const filesRemoved = await db.files.deleteNotInPaths(wsId, keepPaths);

    opts.onProgress?.({ done: walked.length, total: walked.length, currentPath: "analyzing..." });
    const analyzeStats = await runLanguageAnalysis(
      db,
      this.rootPath,
      allPaths,
      opts.force ? undefined : changedPaths,
    );

    await db.workspaces.setLastFullScan(wsId, now);

    return {
      filesDiscovered: walked.length,
      filesUpserted,
      filesRemoved,
      skippedUnchanged,
      symbolsWritten: analyzeStats.symbolsWritten,
      importsWritten: analyzeStats.importsWritten,
      analysisErrors: analyzeStats.errors,
      callsWritten: analyzeStats.callsWritten,
      embeddingsIndexed: analyzeStats.embeddingsIndexed,
    };
  }

  async close(): Promise<void> {
    this.db?.close();
    this.db = null;
  }
}
