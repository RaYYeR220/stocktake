/**
 * Rebuilds an LST's supply history from its mint and burn instructions.
 *
 * Every SPL stake-pool instruction that mints or burns pool tokens (DepositSol,
 * DepositStake, WithdrawSol, WithdrawStake, UpdateStakePoolBalance) lists the
 * pool's manager fee account, so that account's signature history is a
 * complete and much smaller index than the pool account (which oracle
 * refreshers read every minute). Supply is anchored on a current
 * getTokenSupply reading and walked back through the deltas.
 */
import type { Rpc } from "./chain/rpc.ts";
import type { Db, SupplyChangeRow } from "./db/db.ts";
import { rawToUi, sleep } from "./util.ts";

interface ParsedIx {
  parsed?: { type?: string; info?: { mint?: string; amount?: string; tokenAmount?: { amount?: string } } };
}
interface ParsedTx {
  blockTime?: number | null;
  slot?: number;
  meta?: { err?: unknown; innerInstructions?: Array<{ instructions?: ParsedIx[] }> | null } | null;
  transaction?: { message?: { instructions?: ParsedIx[] } };
}

/** Net change in raw supply of `mint` made by one parsed transaction (mints minus burns). */
export function extractSupplyDelta(tx: unknown, mint: string): { delta: bigint; kinds: string[] } {
  const t = tx as ParsedTx;
  if (!t || t.meta?.err) return { delta: 0n, kinds: [] };
  const all: ParsedIx[] = [...(t.transaction?.message?.instructions ?? []), ...(t.meta?.innerInstructions ?? []).flatMap((x) => x.instructions ?? [])];
  let delta = 0n;
  const kinds: string[] = [];
  for (const ix of all) {
    const type = ix.parsed?.type;
    const info = ix.parsed?.info;
    if (!type || !info || info.mint !== mint) continue;
    const amount = BigInt(info.amount ?? info.tokenAmount?.amount ?? "0");
    if (type === "mintTo" || type === "mintToChecked") {
      delta += amount;
      kinds.push("mint");
    } else if (type === "burn" || type === "burnChecked") {
      delta -= amount;
      kinds.push("burn");
    }
  }
  return { delta, kinds };
}

export interface SupplyPointFull {
  at: string;
  slot: number;
  signature: string;
  delta: number;
  supply: number;
}

/**
 * Supply after each change, anchored on `anchor` (raw supply observed at
 * `anchor.slot`). Changes after the anchor slot are rolled forward.
 */
export function reconstructSeries(changes: SupplyChangeRow[], anchor: { supplyRaw: bigint; slot: number }, decimals: number): SupplyPointFull[] {
  const real = changes.filter((c) => c.kind === "mint" || c.kind === "burn" || c.kind === "mixed");
  const sorted = [...real].sort((a, b) => a.slot - b.slot || a.ord - b.ord);
  const after = new Map<string, bigint>();
  let running = anchor.supplyRaw;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const c = sorted[i]!;
    if (c.slot > anchor.slot) continue;
    after.set(c.signature, running);
    running -= BigInt(c.delta_raw);
  }
  running = anchor.supplyRaw;
  for (const c of sorted) {
    if (c.slot <= anchor.slot) continue;
    running += BigInt(c.delta_raw);
    after.set(c.signature, running);
  }
  return sorted.map((c) => ({
    at: new Date((c.block_time ?? 0) * 1000).toISOString(),
    slot: c.slot,
    signature: c.signature,
    delta: rawToUi(BigInt(c.delta_raw), decimals),
    supply: rawToUi(after.get(c.signature)!, decimals),
  }));
}

/** End-of-day (UTC) supply for every day in [fromDay, toDay]. */
export function dailyCloses(points: SupplyPointFull[], fromDay: string, toDay: string): Array<{ day: string; supply: number }> {
  if (points.length === 0) return [];
  const out: Array<{ day: string; supply: number }> = [];
  const first = points[0]!;
  let supply = first.supply - first.delta;
  let i = 0;
  for (let d = Date.parse(`${fromDay}T00:00:00Z`); d <= Date.parse(`${toDay}T00:00:00Z`); d += 86_400_000) {
    const end = new Date(d + 86_400_000).toISOString();
    while (i < points.length && points[i]!.at < end) supply = points[i++]!.supply;
    out.push({ day: new Date(d).toISOString().slice(0, 10), supply });
  }
  return out;
}

/** Large moves in a series: at least `minPct` of supply or `minTokens` tokens. */
export function bigMoves(points: SupplyPointFull[], minPct = 0.01, minTokens = 25_000): SupplyPointFull[] {
  return points.filter((p) => {
    const before = p.supply - p.delta;
    return Math.abs(p.delta) >= minTokens || (before > 0 && Math.abs(p.delta) / before >= minPct);
  });
}

/** Retries rate-limited batches with long pauses; a backfill can wait, it should not die. */
async function withPatience<T>(fn: () => Promise<T>, log: (s: string) => void, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1) throw e;
      const wait = 20_000 * (i + 1);
      log(`rpc: ${(e as Error).message}; waiting ${wait / 1000} s`);
      await sleep(wait);
    }
  }
}

export interface BackfillOptions {
  rpc: Rpc;
  db: Db;
  mint: string;
  decimals: number;
  feeAccount: string;
  sinceMs: number;
  log?: (s: string) => void;
  batchSize?: number;
  pauseMs?: number;
  maxTx?: number;
}

/** Lists, fetches and stores supply changes for `mint` back to `sinceMs`. Re-runs only fetch what is missing. */
export async function backfillLst(o: BackfillOptions): Promise<{ listed: number; fetched: number; changes: number; anchor: { supplyRaw: string; slot: number } }> {
  const log = o.log ?? (() => {});
  const batchSize = o.batchSize ?? 25;
  const pause = o.pauseMs ?? 1100;
  // Anchor first: every change at or before the anchor slot is then guaranteed to be listed below.
  const supply = await o.rpc.call<{ context: { slot: number }; value: { amount: string } }>("getTokenSupply", [o.mint, { commitment: "confirmed" }]);
  const anchor = { supplyRaw: supply.value.amount, slot: supply.context.slot };
  const known = o.db.knownSupplySignatures(o.mint);
  // A stored anchor marks a run that completed: everything at or before its slot is already in place.
  const prior = o.db.supplyAnchor(o.mint);
  const stopSlot = prior && prior.sinceMs <= o.sinceMs ? prior.slot : -1;
  const todo: Array<{ signature: string; slot: number; blockTime: number | null; err: unknown; ord: number }> = [];
  let before: string | undefined;
  let listed = 0;
  let ord = 0;
  for (let page = 0; page < 200; page++) {
    const sigs = await o.rpc.getSignaturesForAddress(o.feeAccount, { before, limit: 1000 });
    if (sigs.length === 0) break;
    let reachedStart = false;
    for (const s of sigs) {
      listed++;
      // Listing is newest first; a decreasing ord keeps same-slot order when sorted ascending.
      ord--;
      if ((s.blockTime !== null && s.blockTime * 1000 < o.sinceMs) || s.slot <= stopSlot) {
        reachedStart = true;
        break;
      }
      if (!known.has(s.signature)) todo.push({ ...s, ord });
    }
    before = sigs[sigs.length - 1]!.signature;
    if (reachedStart || sigs.length < 1000) break;
  }
  log(`${o.mint.slice(0, 6)}: ${listed} signatures listed, ${todo.length} new`);

  const failed = todo.filter((t) => t.err);
  for (const f of failed) o.db.insertSupplyChange({ mint: o.mint, signature: f.signature, slot: f.slot, block_time: f.blockTime, delta_raw: "0", kind: "failed", ord: f.ord });

  const toFetch = todo.filter((t) => !t.err).slice(0, o.maxTx ?? Infinity);
  let fetched = 0;
  let changes = 0;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    const chunk = toFetch.slice(i, i + batchSize);
    const txs = await withPatience(() => o.rpc.getTransactionsParsed(chunk.map((c) => c.signature)), log);
    chunk.forEach((c, k) => {
      const tx = txs[k];
      if (!tx) return; // left for the next run
      fetched++;
      const { delta, kinds } = extractSupplyDelta(tx, o.mint);
      const kind = kinds.length === 0 ? "none" : new Set(kinds).size > 1 ? "mixed" : kinds[0]!;
      if (kind !== "none") changes++;
      o.db.insertSupplyChange({ mint: o.mint, signature: c.signature, slot: c.slot, block_time: c.blockTime, delta_raw: delta.toString(), kind, ord: c.ord });
    });
    if ((i / batchSize) % 20 === 0) log(`${o.mint.slice(0, 6)}: ${Math.min(i + batchSize, toFetch.length)}/${toFetch.length} transactions`);
    if (i + batchSize < toFetch.length) await sleep(pause);
  }

  if (fetched < toFetch.length) log(`${o.mint.slice(0, 6)}: ${toFetch.length - fetched} transactions not returned; they are retried on the next run`);
  // Store the anchor only once every change up to it is in place.
  if (fetched === toFetch.length) o.db.setSupplyAnchor(o.mint, anchor.supplyRaw, anchor.slot, o.sinceMs);
  return { listed, fetched, changes, anchor };
}
