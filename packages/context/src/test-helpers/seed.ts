import type { CodeMapDatabase } from "@codemap/storage";
import { blake3Hex, fileId, workspaceId, symbolId, type SymbolKind } from "@codemap/core";

export async function seedContextFixture(db: CodeMapDatabase, rootPath: string): Promise<string> {
  const wsId = workspaceId(rootPath);
  const now = new Date().toISOString();

  await db.workspaces.upsert({
    id: wsId,
    rootPath,
    name: "fixture",
    status: "idle",
    createdAt: now,
    updatedAt: now,
  });

  const files = [
    { path: "src/auth/password.ts", lang: "typescript" },
    { path: "src/auth/session.ts", lang: "typescript" },
    { path: "src/routes/auth.ts", lang: "typescript" },
    { path: "src/email/reset.ts", lang: "typescript" },
    { path: "src/utils/string.ts", lang: "typescript" },
  ];

  for (const f of files) {
    const fid = fileId(wsId, f.path);
    await db.files.upsert({
      id: fid,
      workspaceId: wsId,
      path: f.path,
      language: f.lang,
      contentHash: `hash-${f.path}`,
      sizeBytes: 100,
      mtimeNs: 0,
      indexedAt: now,
      analysisStatus: "ok",
      analysisError: null,
    });
  }

  const symbols = [
    { file: "src/auth/password.ts", kind: "function", name: "resetPassword", qname: "auth.resetPassword" },
    { file: "src/auth/password.ts", kind: "function", name: "hashPassword", qname: "auth.hashPassword" },
    { file: "src/auth/session.ts", kind: "class", name: "SessionService", qname: "auth.SessionService" },
    { file: "src/routes/auth.ts", kind: "function", name: "registerAuthRoutes", qname: "routes.registerAuthRoutes" },
    { file: "src/email/reset.ts", kind: "function", name: "sendResetEmail", qname: "email.sendResetEmail" },
    { file: "src/utils/string.ts", kind: "function", name: "trim", qname: "utils.trim" },
  ];

  for (const s of symbols) {
    const fid = fileId(wsId, s.file);
    const sid = symbolId(wsId, s.file, s.kind, s.qname, 0);
    await db.symbols.upsert(
      {
        id: sid,
        workspaceId: wsId,
        fileId: fid,
        kind: s.kind as SymbolKind,
        name: s.name,
        qualifiedName: s.qname,
        span: { startLine: 1, startCol: 0, endLine: 10, endCol: 0 },
        signature: null,
        visibility: null,
        contentHash: null,
      },
      s.file,
    );
    await db.client.execute({
      sql: `INSERT INTO symbol_fts (symbol_id, qualified_name, name, signature) VALUES (?, ?, ?, '')`,
      args: [sid, s.qname, s.name],
    });
  }

  const authFile = fileId(wsId, "src/routes/auth.ts");
  const passwordFile = fileId(wsId, "src/auth/password.ts");
  await db.imports.upsertDependency({
    id: blake3Hex(`dep:${authFile}:password`),
    workspaceId: wsId,
    fromFileId: authFile,
    toFileId: passwordFile,
    toModule: "../auth/password",
    kind: "import",
  });

  return wsId;
}
