import type { CodeMapDatabase } from "@codemap/storage";
import { blake3Hex, fileId, workspaceId, symbolId, type SymbolKind } from "@codemap/core";

async function seedCall(
  db: CodeMapDatabase,
  wsId: string,
  callerQname: string,
  calleeQname: string,
  callerPath: string,
  line: number,
): Promise<void> {
  const caller = await db.symbols.findByQualifiedName(wsId, callerQname);
  const callee = await db.symbols.findByQualifiedName(wsId, calleeQname);
  if (!caller || !callee) return;

  await db.graph.upsertCallEdge({
    id: blake3Hex(`call:${caller.id}:${callee.id}:${line}`),
    workspaceId: wsId,
    callerSymbolId: caller.id,
    calleeSymbolId: callee.id,
    calleeName: callee.name,
    fileId: caller.fileId,
    startLine: line,
    startCol: 0,
  });
}

type SymbolSeed = {
  file: string;
  kind: string;
  name: string;
  qname: string;
  signature?: string;
};

type DepSeed = { from: string; to: string; module: string };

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
    { path: "src/billing/stripe.ts", lang: "typescript" },
    { path: "src/billing/invoice.ts", lang: "typescript" },
    { path: "src/users/profile.ts", lang: "typescript" },
    { path: "src/middleware/rateLimit.ts", lang: "typescript" },
    { path: "src/db/migrations/users.ts", lang: "typescript" },
    { path: "src/api/webhook.ts", lang: "typescript" },
  ];

  for (const f of files) {
    await db.files.upsert({
      id: fileId(wsId, f.path),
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

  const symbols: SymbolSeed[] = [
    { file: "src/auth/password.ts", kind: "function", name: "resetPassword", qname: "auth.resetPassword" },
    { file: "src/auth/password.ts", kind: "function", name: "hashPassword", qname: "auth.hashPassword" },
    { file: "src/auth/session.ts", kind: "class", name: "SessionService", qname: "auth.SessionService" },
    { file: "src/routes/auth.ts", kind: "function", name: "registerAuthRoutes", qname: "routes.registerAuthRoutes" },
    { file: "src/email/reset.ts", kind: "function", name: "sendResetEmail", qname: "email.sendResetEmail" },
    { file: "src/utils/string.ts", kind: "function", name: "trim", qname: "utils.trim" },
    { file: "src/billing/stripe.ts", kind: "function", name: "chargeCustomer", qname: "billing.chargeCustomer" },
    { file: "src/billing/stripe.ts", kind: "function", name: "refundPayment", qname: "billing.refundPayment" },
    { file: "src/billing/invoice.ts", kind: "function", name: "generateInvoice", qname: "billing.generateInvoice" },
    { file: "src/users/profile.ts", kind: "function", name: "updateProfile", qname: "users.updateProfile" },
    { file: "src/users/profile.ts", kind: "function", name: "getUser", qname: "users.getUser" },
    { file: "src/middleware/rateLimit.ts", kind: "function", name: "rateLimitMiddleware", qname: "middleware.rateLimitMiddleware" },
    { file: "src/db/migrations/users.ts", kind: "function", name: "migrateUsersTable", qname: "db.migrateUsersTable" },
    { file: "src/api/webhook.ts", kind: "function", name: "handleStripeWebhook", qname: "api.handleStripeWebhook" },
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
        signature: s.signature ?? null,
        visibility: null,
        contentHash: null,
      },
      s.file,
    );
    await db.client.execute({
      sql: `INSERT INTO symbol_fts (symbol_id, qualified_name, name, signature) VALUES (?, ?, ?, ?)`,
      args: [sid, s.qname, s.name, s.signature ?? ""],
    });
  }

  const deps: DepSeed[] = [
    { from: "src/routes/auth.ts", to: "src/auth/password.ts", module: "../auth/password" },
    { from: "src/email/reset.ts", to: "src/auth/password.ts", module: "../auth/password" },
    { from: "src/billing/stripe.ts", to: "src/billing/invoice.ts", module: "./invoice" },
    { from: "src/api/webhook.ts", to: "src/billing/stripe.ts", module: "../billing/stripe" },
    { from: "src/routes/auth.ts", to: "src/middleware/rateLimit.ts", module: "../middleware/rateLimit" },
  ];

  for (const d of deps) {
    await db.imports.upsertDependency({
      id: blake3Hex(`dep:${fileId(wsId, d.from)}:${d.to}`),
      workspaceId: wsId,
      fromFileId: fileId(wsId, d.from),
      toFileId: fileId(wsId, d.to),
      toModule: d.module,
      kind: "import",
    });
  }

  await seedCall(db, wsId, "routes.registerAuthRoutes", "auth.resetPassword", "src/routes/auth.ts", 5);
  await seedCall(db, wsId, "email.sendResetEmail", "auth.resetPassword", "src/email/reset.ts", 8);
  await seedCall(db, wsId, "auth.resetPassword", "auth.hashPassword", "src/auth/password.ts", 12);

  return wsId;
}
