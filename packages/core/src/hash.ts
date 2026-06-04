import { createHash } from "node:crypto";

export function blake3Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function fileContentHash(content: Buffer): string {
  return blake3Hex(content);
}

export function symbolId(
  workspaceId: string,
  filePath: string,
  kind: string,
  qualifiedName: string,
  startByte: number,
): string {
  return blake3Hex(`${workspaceId}:${filePath}:${kind}:${qualifiedName}:${startByte}`);
}

export function fileId(workspaceId: string, relPath: string): string {
  return blake3Hex(`${workspaceId}:file:${relPath}`);
}

export function workspaceId(rootPath: string): string {
  return blake3Hex(`ws:${rootPath}`);
}
