import { describe, expect, it } from "vitest";
import { createRpc, RpcError } from "../src/chain/rpc.ts";
import { loadConfig, redactUrl } from "../src/config.ts";

describe("rpc client", () => {
  it("retries 429 and returns results", async () => {
    let n = 0;
    const f = (async () => (++n < 3 ? new Response("", { status: 429 }) : new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { epoch: 1109, absoluteSlot: 1, slotIndex: 1, slotsInEpoch: 432000 } })))) as unknown as typeof fetch;
    const slept: number[] = [];
    const rpc = createRpc("http://x", { fetch: f, sleep: async (ms) => void slept.push(ms) });
    expect((await rpc.getEpochInfo()).epoch).toBe(1109);
    expect(slept).toEqual([1500, 3000]);
  });

  it("maps JSON-RPC errors and batch results by id", async () => {
    const f = (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init!.body));
      if (!Array.isArray(body)) return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "bad" } }));
      return new Response(JSON.stringify([...body].reverse().map((b: { id: number }, i: number) => (i === 0 ? { id: b.id, error: { code: 1, message: "x" } } : { id: b.id, result: `r${b.id}` }))));
    }) as unknown as typeof fetch;
    const rpc = createRpc("http://x", { fetch: f, sleep: async () => {} });
    await expect(rpc.getEpochInfo()).rejects.toBeInstanceOf(RpcError);
    const out = await rpc.batch<string>("m", [[1], [2], [3]]);
    expect(out[0]).toMatch(/^r\d+$/);
    expect(out[1]).toMatch(/^r\d+$/);
    expect(out[2]).toBeNull();
  });
});

describe("config", () => {
  it("defaults to 127.0.0.1:8081 and reads env", () => {
    const c = loadConfig({});
    expect(c).toMatchObject({ host: "127.0.0.1", port: 8081, jobs: true, chainEveryMs: 3_600_000, cgEveryMs: 86_400_000 });
    expect(loadConfig({ PORT: "9000", STOCKTAKE_JOBS: "off" })).toMatchObject({ port: 9000, jobs: false });
  });

  it("hides api keys in URLs", () => {
    expect(redactUrl("https://mainnet.helius-rpc.com/?api-key=abc123")).toBe("https://mainnet.helius-rpc.com/?api-key=***");
    expect(redactUrl("not a url")).toBe("invalid-url");
  });
});
