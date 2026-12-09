import { sleep } from "../util.ts";

export class RpcError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
    this.name = "RpcError";
  }
}

export interface RpcDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface EpochInfo {
  epoch: number;
  absoluteSlot: number;
  slotIndex: number;
  slotsInEpoch: number;
  blockHeight?: number;
}

export interface AccountBase64 {
  lamports: number;
  owner: string;
  data: [string, "base64"];
  space?: number;
}

export interface SignatureInfo {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
}

type JsonRpcResponse<T> = { id: number; result?: T; error?: { code: number; message: string } };

/**
 * Minimal Solana JSON-RPC client: the handful of reads Stocktake needs, with
 * retry on 429 / 5xx and batch support for transaction backfills.
 */
export function createRpc(url: string, deps: RpcDeps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const wait = deps.sleep ?? sleep;
  const timeoutMs = deps.timeoutMs ?? 60_000;
  let nextId = 0;

  async function post(body: unknown): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        if (attempt < 3) {
          await wait(1000 * 2 ** attempt);
          continue;
        }
        throw new RpcError(`rpc network error: ${(e as Error).message}`);
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt < 4) {
          await wait(1500 * 2 ** attempt);
          continue;
        }
        throw new RpcError(`rpc http ${res.status}`, res.status);
      }
      if (!res.ok) throw new RpcError(`rpc http ${res.status}`, res.status);
      return res.json();
    }
  }

  async function call<T>(method: string, params: unknown[] = []): Promise<T> {
    const j = (await post({ jsonrpc: "2.0", id: ++nextId, method, params })) as JsonRpcResponse<T>;
    if (j.error) throw new RpcError(`${method}: ${j.error.message}`, j.error.code);
    return j.result as T;
  }

  /** One HTTP request carrying many calls; results come back in request order. Failed entries are null. */
  async function batch<T>(method: string, paramsList: unknown[][]): Promise<Array<T | null>> {
    if (paramsList.length === 0) return [];
    const base = nextId;
    nextId += paramsList.length;
    const body = paramsList.map((params, i) => ({ jsonrpc: "2.0", id: base + i + 1, method, params }));
    const raw = (await post(body)) as JsonRpcResponse<T>[] | JsonRpcResponse<T>;
    if (!Array.isArray(raw)) throw new RpcError(`${method} batch: ${raw.error?.message ?? "unexpected response"}`, raw.error?.code);
    const byId = new Map(raw.map((r) => [r.id, r]));
    return paramsList.map((_, i) => {
      const r = byId.get(base + i + 1);
      return r && !r.error && r.result !== undefined ? (r.result as T) : null;
    });
  }

  return {
    call,
    batch,
    getEpochInfo: () => call<EpochInfo>("getEpochInfo", [{ commitment: "confirmed" }]),
    getAccountBase64: async (address: string) =>
      (await call<{ value: AccountBase64 | null }>("getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }])).value,
    getMultipleBase64: async (addresses: string[]) =>
      (await call<{ value: Array<AccountBase64 | null> }>("getMultipleAccounts", [addresses, { encoding: "base64", commitment: "confirmed" }])).value,
    getTokenSupply: async (mint: string) =>
      (await call<{ value: { amount: string; decimals: number; uiAmountString: string } }>("getTokenSupply", [mint, { commitment: "confirmed" }])).value,
    /** Stake accounts delegated to `vote` (voter pubkey sits at byte 124 of a delegated stake account). */
    getStakeAccountsByVoter: (vote: string) =>
      call<unknown[]>("getProgramAccounts", [
        "Stake11111111111111111111111111111111111111",
        { encoding: "jsonParsed", commitment: "confirmed", filters: [{ memcmp: { offset: 124, bytes: vote } }] },
      ]),
    getSignaturesForAddress: (address: string, opts: { before?: string; until?: string; limit?: number } = {}) =>
      call<SignatureInfo[]>("getSignaturesForAddress", [address, { limit: opts.limit ?? 1000, before: opts.before, until: opts.until, commitment: "confirmed" }]),
    getTransactionsParsed: (signatures: string[]) =>
      batch<unknown>(
        "getTransaction",
        signatures.map((s) => [s, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]),
      ),
    getBalance: async (address: string) => (await call<{ value: number }>("getBalance", [address, { commitment: "confirmed" }])).value,
  };
}

export type Rpc = ReturnType<typeof createRpc>;
