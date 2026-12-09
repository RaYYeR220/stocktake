import { backfillLst, reconstructSeries } from "./backfill.ts";
import type { Cg, CgResult } from "./cg/client.ts";
import { parseCompaniesByCoin, parseEntity, parseHoldingChart, parseOnchainToken, parseSimplePrice, parseTransactions } from "./cg/parse.ts";
import type { Rpc } from "./chain/rpc.ts";
import type { Company } from "./companies.ts";
import type { Db } from "./db/db.ts";
import { detectLstSupplyChanges, detectSnapshotEvents, type StEvent, type SupplyPoint } from "./events.ts";
import { flattenSnapshot, takeSnapshot } from "./snapshot.ts";

/** Start of the reconstructed LST history. */
export const BACKFILL_SINCE = Date.parse("2026-09-01T00:00:00Z");

export interface RecorderDeps {
  rpc: Rpc;
  cg: Cg;
  db: Db;
  companies: readonly Company[];
  log: (s: string) => void;
  now?: () => number;
}

/** Reconstructed supply points for an LST (empty until a backfill has run). */
export function lstSeries(db: Db, mint: string, decimals: number): SupplyPoint[] {
  const anchor = db.supplyAnchor(mint);
  if (!anchor) return [];
  return reconstructSeries(db.supplyChanges(mint), anchor, decimals).map((p) => ({ at: p.at, supply: p.supply, signature: p.signature }));
}

export function createRecorder(d: RecorderDeps) {
  const now = d.now ?? Date.now;
  let chainRunning = false;
  let cgRunning = false;

  /** Hourly: snapshot every watched company, extend LST histories, run detectors. */
  async function chainSnapshot(): Promise<{ snapshots: number; events: StEvent[] }> {
    if (chainRunning) return { snapshots: 0, events: [] };
    chainRunning = true;
    try {
      const info = await d.rpc.getEpochInfo();
      const at = new Date(now()).toISOString();
      const found: StEvent[] = [];
      let n = 0;
      for (const c of d.companies) {
        if (c.validators.length + c.lsts.length + c.kamino.length === 0) continue;
        const prev = d.db.latestSnapshot(c.id);
        const snap = await takeSnapshot(d.rpc, c, { epoch: info.epoch, slot: info.absoluteSlot, at });
        d.db.insertSnapshot(snap, flattenSnapshot(snap));
        n++;
        if (snap.errors.length) d.log(`snapshot ${c.id}: ${snap.errors.join("; ")}`);
        found.push(...detectSnapshotEvents(c, prev, snap));
      }
      for (const c of d.companies) {
        for (const l of c.lsts) {
          if (!l.managerFeeAccount) continue;
          const anchor = d.db.supplyAnchor(l.mint);
          if (!anchor) {
            // Full history is a one-off job (pnpm backfill); the hourly job only extends it.
            d.log(`lst history ${l.symbol}: not backfilled yet (run pnpm backfill ${l.symbol}); using hourly snapshots`);
            const since = new Date(now() - 2 * 86_400_000).toISOString();
            const series = d.db.metricSeries(c.id, "lst_supply", l.mint, since).map((p) => ({ at: p.at, supply: p.value }));
            found.push(...detectLstSupplyChanges(c, l.mint, series));
            continue;
          }
          try {
            await backfillLst({ rpc: d.rpc, db: d.db, mint: l.mint, decimals: l.decimals, feeAccount: l.managerFeeAccount, sinceMs: anchor.sinceMs, log: d.log });
            found.push(...detectLstSupplyChanges(c, l.mint, lstSeries(d.db, l.mint, l.decimals)));
          } catch (e) {
            d.log(`lst history ${l.symbol}: ${(e as Error).message}`);
          }
        }
      }
      const fresh = d.db.insertEvents(found);
      for (const e of fresh) d.log(`event ${e.kind} ${e.companyId}: ${e.sentence}`);
      d.db.setMeta("last_chain_snapshot", at);
      return { snapshots: n, events: fresh };
    } finally {
      chainRunning = false;
    }
  }

  function store<T>(endpoint: string, entityId: string | null, r: CgResult<unknown>, parse: (raw: unknown) => T): T | null {
    let parsed: T | null = null;
    try {
      parsed = parse(r.data);
    } catch (e) {
      d.log(`cg parse ${endpoint} ${entityId ?? ""}: ${(e as Error).message.slice(0, 200)}`);
    }
    d.db.insertCg(endpoint, entityId, r.receipt, r.body, parsed ?? undefined);
    return parsed;
  }

  async function attempt(label: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      d.log(`cg ${label}: ${(e as Error).message}`);
    }
  }

  /** Hourly: SOL price and tokenized-share prices. */
  async function pricePull() {
    await attempt("simple price", async () => {
      store("/simple/price", null, await d.cg.simplePrice(["solana"]), (x) => parseSimplePrice(x, "solana"));
    });
    for (const c of d.companies) {
      for (const t of c.tokenizedShares) {
        await attempt(`token ${t.symbol}`, async () => {
          store("/onchain/networks/solana/tokens/{address}", t.mint, await d.cg.onchainToken(t.mint), parseOnchainToken);
        });
      }
    }
    d.db.setMeta("last_price_pull", new Date(now()).toISOString());
  }

  /** Daily: CoinGecko public treasury data for every company. */
  async function cgPull() {
    if (cgRunning) return;
    cgRunning = true;
    try {
      let entities: unknown = null;
      await attempt("entities list", async () => {
        const r = await d.cg.entitiesList(1);
        entities = r.data;
        store("/entities/list", null, r, (x) => (x as unknown[]).length);
      });
      await attempt("companies by coin", async () => {
        const r = await d.cg.companiesByCoin("solana");
        store("/companies/public_treasury/{coin_id}", "solana", r, (x) => parseCompaniesByCoin(x, entities ?? []));
      });
      for (const c of d.companies) {
        await attempt(`entity ${c.cgEntityId}`, async () => {
          store("/public_treasury/{entity_id}", c.cgEntityId, await d.cg.entity(c.cgEntityId), (x) => parseEntity(x));
        });
        await attempt(`transactions ${c.cgEntityId}`, async () => {
          store("/public_treasury/{entity_id}/transaction_history", c.cgEntityId, await d.cg.transactionHistory(c.cgEntityId), (x) => parseTransactions(x));
        });
        if (c.coverage === "watched" || c.latestDisclosure) {
          await attempt(`chart ${c.cgEntityId}`, async () => {
            store("/public_treasury/{entity_id}/{coin_id}/holding_chart", c.cgEntityId, await d.cg.holdingChart(c.cgEntityId, "solana", 365), parseHoldingChart);
          });
        }
      }
      await pricePull();
      d.db.setMeta("last_cg_pull", new Date(now()).toISOString());
      d.log(`cg pull done (${d.cg.callCount()} calls so far)`);
    } finally {
      cgRunning = false;
    }
  }

  return { chainSnapshot, cgPull, pricePull };
}

export type Recorder = ReturnType<typeof createRecorder>;
