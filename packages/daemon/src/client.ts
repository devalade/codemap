import { connect } from "node:net";
import { existsSync } from "node:fs";
import type { JsonRpcRequest, JsonRpcResponse } from "./protocol.js";
import { daemonSocketFile } from "./paths.js";

export function socketPath(): string {
  return daemonSocketFile();
}

export function daemonEnabled(): boolean {
  return process.env.CODEMAP_USE_DAEMON !== "0";
}

export function isDaemonReachable(sock = socketPath()): Promise<boolean> {
  if (!daemonEnabled()) return Promise.resolve(false);
  if (!existsSync(sock)) return Promise.resolve(false);
  return daemonCall("ping", {}, sock)
    .then(() => true)
    .catch(() => false);
}

export function daemonCall<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  sock = socketPath(),
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!existsSync(sock)) {
      reject(new Error("Daemon socket not found. Run: codemap daemon start"));
      return;
    }

    const client = connect(sock);
    let buf = "";
    let settled = false;
    const id = Date.now();

    const finish = (err?: Error, result?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.destroy();
      if (err) reject(err);
      else resolve(result as T);
    };

    const timer = setTimeout(() => finish(new Error(`RPC timeout: ${method}`)), timeoutMs);

    client.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let lineEnd = buf.indexOf("\n");
      while (lineEnd >= 0) {
        const line = buf.slice(0, lineEnd);
        buf = buf.slice(lineEnd + 1);
        lineEnd = buf.indexOf("\n");

        let res: JsonRpcResponse;
        try {
          res = JSON.parse(line.trim()) as JsonRpcResponse;
        } catch {
          continue;
        }
        if (res.id !== id) continue;

        if (res.error) {
          finish(new Error(res.error.message));
        } else {
          finish(undefined, res.result as T);
        }
        return;
      }
    });

    client.on("error", (e) => finish(e));
    client.on("connect", () => {
      const req: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
      client.write(JSON.stringify(req) + "\n");
    });
  });
}
