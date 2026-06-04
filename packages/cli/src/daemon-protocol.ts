export interface JsonRpcRequest {
  jsonrpc?: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export function parseLine(line: string): JsonRpcRequest | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const msg = JSON.parse(trimmed) as JsonRpcRequest;
    if (!msg.method) return null;
    return msg;
  } catch {
    return null;
  }
}

export function formatResponse(
  id: number | string | null,
  result?: unknown,
  error?: { code: number; message: string; data?: unknown },
): string {
  const body: JsonRpcResponse = { jsonrpc: "2.0", id: id ?? null };
  if (error) body.error = error;
  else body.result = result ?? null;
  return JSON.stringify(body) + "\n";
}
