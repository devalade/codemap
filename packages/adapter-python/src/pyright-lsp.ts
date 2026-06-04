import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { SymbolKind } from "@codemap/core";

const require = createRequire(import.meta.url);

export interface PyrightSymbol {
  kind: SymbolKind;
  name: string;
  qualifiedName: string;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  startByte: number;
  signature: string | null;
}

interface LspRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

interface LspDocumentSymbol {
  name: string;
  kind: number;
  range: LspRange;
  selectionRange?: LspRange;
  detail?: string;
  children?: LspDocumentSymbol[];
}

interface LspSymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: { uri: string; range: LspRange };
}

const LSP_TO_KIND: Record<number, SymbolKind> = {
  5: "class",
  6: "method",
  8: "field",
  9: "method",
  10: "enum",
  11: "interface",
  12: "function",
  13: "variable",
  14: "constant",
  4: "module",
  3: "namespace",
};

export function resolvePyrightLangserver(): string | null {
  try {
    return require.resolve("pyright/dist/pyright-langserver.js");
  } catch {
    return null;
  }
}

export function isPyrightAvailable(): boolean {
  return resolvePyrightLangserver() !== null;
}

function mapKind(lspKind: number): SymbolKind {
  return LSP_TO_KIND[lspKind] ?? "unknown";
}

function pushSymbol(
  out: PyrightSymbol[],
  name: string,
  qname: string,
  kind: number,
  range: LspRange,
  detail?: string,
): void {
  out.push({
    kind: mapKind(kind),
    name,
    qualifiedName: qname,
    startLine: range.start.line + 1,
    startCol: range.start.character,
    endLine: range.end.line + 1,
    endCol: range.end.character,
    startByte: 0,
    signature: detail ?? null,
  });
}

function flattenDocumentSymbols(
  nodes: LspDocumentSymbol[],
  prefix: string[],
  out: PyrightSymbol[],
): void {
  for (const node of nodes) {
    const parts = [...prefix, node.name];
    const qname = parts.join(".");
    const range = node.selectionRange ?? node.range;
    pushSymbol(out, node.name, qname, node.kind, range, node.detail);
    if (node.children?.length) {
      flattenDocumentSymbols(node.children, parts, out);
    }
  }
}

function parseSymbolInformation(nodes: LspSymbolInformation[], out: PyrightSymbol[]): void {
  for (const node of nodes) {
    const qname = node.containerName ? `${node.containerName}.${node.name}` : node.name;
    pushSymbol(out, node.name, qname, node.kind, node.location.range);
  }
}

function isSymbolInformation(
  node: LspDocumentSymbol | LspSymbolInformation,
): node is LspSymbolInformation {
  return "location" in node && !("range" in node);
}

function formatMessage(msg: object): string {
  const body = JSON.stringify(msg);
  return `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`;
}

export class PyrightLangServer {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();

  constructor(private readonly langserverPath: string) {}

  async start(rootPath: string): Promise<void> {
    this.proc = spawn(process.execPath, [this.langserverPath, "--stdio"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.proc.stdout.on("data", (chunk: Buffer) => this.onData(chunk.toString("utf8")));
    this.proc.stderr.on("data", () => {
      /* pyright logs to stderr */
    });

    const rootUri = pathToFileURL(resolve(rootPath)).href;
    await this.request("initialize", {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: "workspace" }],
      capabilities: {},
    });
    this.notify("initialized", {});
  }

  async documentSymbols(absPath: string, relPath: string): Promise<PyrightSymbol[]> {
    const uri = pathToFileURL(absPath).href;
    let text: string;
    try {
      text = readFileSync(absPath, "utf8");
    } catch (e) {
      throw new Error(`cannot read ${relPath}: ${e}`);
    }

    this.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "python", version: 1, text },
    });

    const result = (await this.request("textDocument/documentSymbol", {
      textDocument: { uri },
    })) as Array<LspDocumentSymbol | LspSymbolInformation> | null;

    this.notify("textDocument/didClose", { textDocument: { uri } });

    if (!result?.length) return [];
    const out: PyrightSymbol[] = [];
    if (isSymbolInformation(result[0]!)) {
      parseSymbolInformation(result as LspSymbolInformation[], out);
    } else {
      flattenDocumentSymbols(result as LspDocumentSymbol[], [], out);
    }
    return out;
  }

  async shutdown(): Promise<void> {
    if (!this.proc) return;
    try {
      await this.request("shutdown", null);
      this.notify("exit", null);
    } catch {
      /* ignore */
    }
    this.proc.kill();
    this.proc = null;
  }

  private notify(method: string, params: unknown): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`LSP timeout: ${method}`));
        }
      }, 30_000);
    });
  }

  private send(msg: object): void {
    if (!this.proc?.stdin.writable) throw new Error("pyright langserver not running");
    this.proc.stdin.write(formatMessage(msg));
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;

      const header = this.buffer.slice(0, headerEnd);
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }

      const length = Number(match[1]);
      const bodyStart = headerEnd + 4;
      if (this.buffer.length < bodyStart + length) return;

      const body = this.buffer.slice(bodyStart, bodyStart + length);
      this.buffer = this.buffer.slice(bodyStart + length);

      try {
        this.handleMessage(JSON.parse(body) as Record<string, unknown>);
      } catch {
        /* skip malformed */
      }
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (msg.method === "window/logMessage") return;

    const id = msg.id;
    if (typeof id === "number" && typeof msg.method === "string") {
      this.send({ jsonrpc: "2.0", id, result: null });
      return;
    }

    if (typeof id === "number" && this.pending.has(id)) {
      const { resolve, reject } = this.pending.get(id)!;
      this.pending.delete(id);
      if (msg.error) {
        reject(new Error(JSON.stringify(msg.error)));
      } else {
        resolve(msg.result ?? null);
      }
      return;
    }
  }
}

export async function analyzeWithPyright(
  rootPath: string,
  relPaths: string[],
): Promise<Map<string, PyrightSymbol[]>> {
  const langserver = resolvePyrightLangserver();
  if (!langserver) return new Map();

  const client = new PyrightLangServer(langserver);
  const out = new Map<string, PyrightSymbol[]>();

  try {
    await client.start(rootPath);
    for (const rel of relPaths) {
      const abs = resolve(rootPath, rel);
      try {
        const symbols = await client.documentSymbols(abs, rel);
        out.set(rel, symbols);
      } catch {
        out.set(rel, []);
      }
    }
  } finally {
    await client.shutdown();
  }

  return out;
}
