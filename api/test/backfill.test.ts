import { describe, expect, it } from "vitest";
import { backfillLst, bigMoves, dailyCloses, extractSupplyDelta, reconstructSeries } from "../src/backfill.ts";
import { createRpc } from "../src/chain/rpc.ts";
import { openDb, type SupplyChangeRow } from "../src/db/db.ts";
import { fixture } from "./helpers.ts";

const FWD = "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm";
const txs = fixture("rpc/tx_fwdsol_samples.json");

describe("extractSupplyDelta (real fwdSOL transactions)", () => {
  it("reads burns, mints and fee mints from inner instructions", () => {
    expect(extractSupplyDelta(txs.withdraw_stake_burn, FWD)).toEqual({ delta: -3483627885n, kinds: ["burn"] });
    expect(extractSupplyDelta(txs.deposit_sol_mint_1_8m, FWD)).toEqual({ delta: 1800000000000000n, kinds: ["mint"] });
    expect(extractSupplyDelta(txs.update_pool_fee_mint, FWD).delta).toBe(191749053n);
    expect(extractSupplyDelta(txs.v1_deposit_sol, FWD).delta).toBe(97529784n);
  });

  it("returns zero for unrelated or failed transactions and other mints", () => {
    expect(extractSupplyDelta(txs.no_supply_change, FWD).delta).toBe(0n);
    expect(extractSupplyDelta(txs.deposit_sol_mint_1_8m, "other").delta).toBe(0n);
    expect(extractSupplyDelta({ ...txs.deposit_sol_mint_1_8m, meta: { ...txs.deposit_sol_mint_1_8m.meta, err: { x: 1 } } }, FWD).delta).toBe(0n);
    expect(extractSupplyDelta(null, FWD).delta).toBe(0n);
  });
});

const row = (signature: string, slot: number, delta: number, blockTime: number, ord = 0): SupplyChangeRow => ({
  mint: FWD, signature, slot, block_time: blockTime, delta_raw: String(delta * 1e9), kind: delta >= 0 ? "mint" : "burn", ord,
});

describe("reconstructSeries", () => {
  const day = (d: string) => Date.parse(`${d}T12:00:00Z`) / 1000;
  const changes = [
    row("a", 100, -1_000_000, day("2026-11-14")),
    row("b", 200, -2_000_000, day("2026-11-30")),
    row("c", 300, 1_800_000, day("2026-12-08")),
    row("d", 400, 5, day("2026-12-09")),
  ];

  it("walks back from the anchor and rolls forward past it", () => {
    const pts = reconstructSeries(changes, { supplyRaw: 2_722_610n * 1_000_000_000n, slot: 350 }, 9);
    expect(pts.map((p) => [p.signature, p.supply])).toEqual([
      ["a", 2_922_610],
      ["b", 922_610],
      ["c", 2_722_610],
      ["d", 2_722_615],
    ]);
    expect(pts[0]!.at).toBe("2026-11-14T12:00:00.000Z");
  });

  it("keeps same-slot order by ord", () => {
    const pts = reconstructSeries([row("x", 5, 10, 1, -2), row("y", 5, -4, 1, -1)], { supplyRaw: 100n * 1_000_000_000n, slot: 5 }, 9);
    expect(pts.map((p) => p.supply)).toEqual([104, 100]);
  });

  it("produces daily closes and big moves", () => {
    const pts = reconstructSeries(changes, { supplyRaw: 2_722_615n * 1_000_000_000n, slot: 400 }, 9);
    const daily = dailyCloses(pts, "2026-11-13", "2026-11-15");
    expect(daily).toEqual([
      { day: "2026-11-13", supply: 3_922_610 },
      { day: "2026-11-14", supply: 2_922_610 },
      { day: "2026-11-15", supply: 2_922_610 },
    ]);
    expect(bigMoves(pts).map((p) => p.signature)).toEqual(["a", "b", "c"]);
  });
});

describe("backfillLst", () => {
  it("lists, fetches, stores and anchors, and re-runs only fetch new transactions", async () => {
    const sigs = [
      { signature: "s3", slot: 30, blockTime: 1_796_000_300, err: null },
      { signature: "s2", slot: 20, blockTime: 1_796_000_200, err: { e: 1 } },
      { signature: "s1", slot: 10, blockTime: 1_796_000_100, err: null },
      { signature: "s0", slot: 5, blockTime: 1_700_000_000, err: null },
    ];
    const byId: Record<string, unknown> = { s3: txs.deposit_sol_mint_1_8m, s1: txs.withdraw_stake_burn };
    let getTx = 0;
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init!.body));
      const reply = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
      if (Array.isArray(body)) {
        getTx += body.length;
        return reply(body.map((b: { id: number; params: [string] }) => ({ jsonrpc: "2.0", id: b.id, result: byId[b.params[0]] ?? null })));
      }
      if (body.method === "getSignaturesForAddress") return reply({ jsonrpc: "2.0", id: body.id, result: body.params[1].before ? [] : sigs });
      if (body.method === "getTokenSupply") return reply({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 40 }, value: { amount: "2722613860929761", decimals: 9 } } });
      throw new Error(body.method);
    }) as unknown as typeof fetch;
    const db = openDb(":memory:");
    const rpc = createRpc("http://rpc", { fetch: fetchFn, sleep: async () => {} });
    const sinceMs = 1_796_000_000_000;
    const r = await backfillLst({ rpc, db, mint: FWD, decimals: 9, feeAccount: "fee", sinceMs, pauseMs: 0 });
    expect(r).toMatchObject({ listed: 4, fetched: 2, changes: 2 });
    expect(getTx).toBe(2);
    expect(db.supplyChanges(FWD).map((c) => [c.signature, c.kind])).toEqual([["s1", "burn"], ["s3", "mint"]]);
    expect(db.supplyChangeCount(FWD)).toBe(3); // the failed transaction is recorded with no delta
    expect(db.supplyAnchor(FWD)).toMatchObject({ supplyRaw: 2722613860929761n, slot: 40 });
    const again = await backfillLst({ rpc, db, mint: FWD, decimals: 9, feeAccount: "fee", sinceMs, pauseMs: 0 });
    expect(again.fetched).toBe(0);
    expect(again.listed).toBe(1); // stops at the stored anchor slot
    expect(getTx).toBe(2);
  });
});
