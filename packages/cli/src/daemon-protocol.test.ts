import { describe, it, expect } from "vitest";
import { formatResponse, parseLine } from "./daemon-protocol.js";

describe("daemon protocol", () => {
  it("round-trips JSON-RPC line", () => {
    const req = parseLine('{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}');
    expect(req?.method).toBe("ping");
    const line = formatResponse(1, { ok: true });
    const res = JSON.parse(line.trim()) as { id: number; result: { ok: boolean } };
    expect(res.id).toBe(1);
    expect(res.result.ok).toBe(true);
  });
});
