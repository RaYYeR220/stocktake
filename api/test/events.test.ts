import { describe, expect, it } from "vitest";
import {
  detectDeactivations,
  detectKaminoNearLiquidation,
  detectLstSupplyChanges,
  detectNewStakeAccounts,
  FORBIDDEN_WORDS,
  type StEvent,
} from "../src/events.ts";
import type { CompanySnapshot } from "../src/snapshot.ts";
import { company, forwardSnapshot, stkeSnapshot } from "./helpers.ts";

const fwd = company("forward");
const POOL_AUTH = "3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA";

function clone(s: CompanySnapshot): CompanySnapshot {
  return JSON.parse(JSON.stringify(s)) as CompanySnapshot;
}

/** The fixture snapshot with the pool's active stake account switched to deactivating. */
function withPoolDeactivating(at: string) {
  const s = clone(forwardSnapshot(at));
  const acc = s.validators[0]!.stakeAccounts.find((a) => a.withdrawer === POOL_AUTH && a.status === "active")!;
  acc.status = "deactivating";
  acc.deactivationEpoch = s.epoch;
  return { s, acc };
}

const all: StEvent[] = [];

describe("detectDeactivations", () => {
  it("fires for company-linked stake that started deactivating", () => {
    const prev = forwardSnapshot("2026-12-09T00:00:00.000Z");
    const { s, acc } = withPoolDeactivating("2026-12-09T01:00:00.000Z");
    const ev = detectDeactivations(fwd, prev, s);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    const e = ev[0]!;
    expect(e.kind).toBe("stake_deactivation");
    expect(e.amounts.sol).toBeCloseTo(acc.sol, 3);
    expect(e.confidence).toBe("branded");
    expect(e.sentence).toMatch(/^979,710 SOL of stake deactivating on Forward's validator Forward Industries \(3JD3…FrXf\)/);
    expect(e.sentence).toMatch(/Next mandatory filing \(10-K\) due in 20 days/);
    expect(e.nextFiling).toMatchObject({ form: "10-K", deadline: "2026-12-29", daysUntil: 20 });
    expect(e.accounts.map((a) => a.role)).toEqual(["company validator (vote account)", "withdraw authority", "stake account"]);
    expect(e.accounts[2]!.url).toBe(`https://solscan.io/account/${acc.address}`);
  });

  it("is silent when the account was already deactivating, or below the threshold", () => {
    const { s: prev } = withPoolDeactivating("2026-12-09T00:00:00.000Z");
    const { s } = withPoolDeactivating("2026-12-09T01:00:00.000Z");
    expect(detectDeactivations(fwd, prev, s)).toEqual([]);
    const small = clone(s);
    small.validators[0]!.stakeAccounts.find((a) => a.status === "deactivating")!.sol = 49_999;
    expect(detectDeactivations(fwd, forwardSnapshot(), small)).toEqual([]);
  });

  it("ignores withdraw authorities with no company link", () => {
    const s = clone(forwardSnapshot());
    const other = s.validators[0]!.stakeAccounts.find((a) => a.withdrawer !== POOL_AUTH && a.withdrawer !== "ANFko3U2ZseojGwtsuxXtL1qz6Cy3ELeVSjofeqESRps" && a.sol > 50_000)!;
    other.status = "deactivating";
    expect(detectDeactivations(fwd, forwardSnapshot(), s)).toEqual([]);
  });

  it("gives the same id for the same deactivation", () => {
    const { s } = withPoolDeactivating("2026-12-09T01:00:00.000Z");
    const { s: again } = withPoolDeactivating("2026-12-09T02:00:00.000Z");
    expect(detectDeactivations(fwd, null, s)[0]!.id).toBe(detectDeactivations(fwd, null, again)[0]!.id);
  });
});

describe("detectNewStakeAccounts", () => {
  it("fires for a new account of 100k SOL or more and names an unknown withdrawer as such", () => {
    const cur = forwardSnapshot("2026-12-09T01:00:00.000Z");
    const prev = clone(cur);
    const linked = new Set(fwd.withdrawAuthorities.map((w) => w.address));
    const big = prev.validators[0]!.stakeAccounts.findIndex((a) => !linked.has(a.withdrawer) && a.sol >= 100_000 && a.status !== "inactive");
    expect(big).toBeGreaterThanOrEqual(0);
    const removed = prev.validators[0]!.stakeAccounts.splice(big, 1)[0]!;
    const ev = detectNewStakeAccounts(fwd, prev, cur);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.amounts.sol).toBeCloseTo(removed.sol, 3);
    expect(ev[0]!.confidence).toBe("inferred");
    expect(ev[0]!.sentence).toMatch(/not attributed to Forward/);
  });

  it("uses the withdrawer's confidence when it is linked", () => {
    const cur = forwardSnapshot("2026-12-09T01:00:00.000Z");
    const prev = clone(cur);
    prev.validators[0]!.stakeAccounts = prev.validators[0]!.stakeAccounts.filter((a) => a.withdrawer !== "ANFko3U2ZseojGwtsuxXtL1qz6Cy3ELeVSjofeqESRps");
    const ev = detectNewStakeAccounts(fwd, prev, cur);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.sentence).toMatch(/1\.25M SOL delegated to Forward's validator/);
    expect(ev[0]!.confidence).toBe("inferred");
    expect(ev[0]!.sentence).toMatch(/\(inferred\)/);
  });

  it("needs a previous snapshot", () => {
    expect(detectNewStakeAccounts(fwd, null, forwardSnapshot())).toEqual([]);
  });
});

describe("detectLstSupplyChanges", () => {
  const mint = fwd.lsts[0]!.mint;
  it("fires once when supply moves 5% or more within 24 h", () => {
    const series = [
      { at: "2026-12-07T00:00:00Z", supply: 925_000 },
      { at: "2026-12-07T23:00:00Z", supply: 922_610 },
      { at: "2026-12-08T22:04:00Z", supply: 2_722_610, signature: "5sig" },
      { at: "2026-12-08T23:00:00Z", supply: 2_722_700 },
      { at: "2026-12-09T00:30:00Z", supply: 2_722_614 },
    ];
    const ev = detectLstSupplyChanges(fwd, mint, series);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.at).toBe("2026-12-08T22:04:00Z");
    expect(ev[0]!.sentence).toMatch(/^fwdSOL supply rose 194\.\d% in 24 h \(925,000 → 2,722,610\): SOL entered Forward's company-branded stake pool fwdSOL\./);
    expect(ev[0]!.accounts.some((a) => a.url === "https://solscan.io/tx/5sig")).toBe(true);
  });

  it("describes falls as SOL leaving the pool", () => {
    const ev = detectLstSupplyChanges(fwd, mint, [
      { at: "2026-11-13T00:00:00Z", supply: 3_800_000 },
      { at: "2026-11-14T12:00:00Z", supply: 3_700_000 },
      { at: "2026-11-14T18:00:00Z", supply: 1_900_000 },
    ]);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.sentence).toMatch(/fell 50\.0% in 24 h .*SOL left Forward's/);
    expect(ev[0]!.amounts.change).toBe(-1_900_000);
  });

  it("is silent for small moves and unknown mints", () => {
    expect(detectLstSupplyChanges(fwd, mint, [{ at: "2026-12-01T00:00:00Z", supply: 1_000_000 }, { at: "2026-12-01T12:00:00Z", supply: 1_040_000 }])).toEqual([]);
    expect(detectLstSupplyChanges(fwd, "unknown", [{ at: "a", supply: 1 }, { at: "b", supply: 2 }])).toEqual([]);
  });
});

describe("detectKaminoNearLiquidation", () => {
  const stke = company("sol-strategies");
  it("is silent at the fixture's 67.5% LTV against 80%", () => {
    expect(detectKaminoNearLiquidation(stke, null, stkeSnapshot())).toEqual([]);
  });

  it("fires when LTV reaches 95% of the liquidation LTV, once", () => {
    const s = clone(stkeSnapshot("2026-12-09T05:00:00.000Z"));
    const k = s.kamino[0]!;
    k.ltv = 0.77;
    k.healthRatio = 0.77 / 0.8;
    k.solPriceUsd = 52.5;
    const ev = detectKaminoNearLiquidation(stke, stkeSnapshot(), s);
    all.push(...ev);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.confidence).toBe("inferred");
    expect(ev[0]!.sentence).toMatch(/^Kamino obligation 2qEa…Fujh \(inferred link to SOL Strategies\) is within 5% of its liquidation LTV: 77\.0% against 80\.0%/);
    expect(ev[0]!.sentence).toMatch(/Next mandatory filing/);
    expect(detectKaminoNearLiquidation(stke, s, s)).toEqual([]);
  });
});

describe("detectLstSupplyChanges on fwdSOL's Dec 4-8 moves", () => {
  const mint = fwd.lsts[0]!.mint;
  // Daily closes and the three large transactions from the backfilled history.
  const series = [
    { at: "2026-12-03T22:00:00Z", supply: 3_669_737 },
    { at: "2026-12-04T22:37:19Z", supply: 1_548_556, signature: "burn1" },
    { at: "2026-12-05T00:32:12Z", supply: 925_389, signature: "burn2" },
    { at: "2026-12-05T23:00:00Z", supply: 922_633 },
    { at: "2026-12-06T12:00:00Z", supply: 922_620 },
    { at: "2026-12-08T22:04:02Z", supply: 2_722_614, signature: "mint1" },
    { at: "2026-12-09T00:30:00Z", supply: 2_722_610 },
  ];
  const ev = detectLstSupplyChanges(fwd, mint, series);

  it("reports each large move once, at the transaction that made it", () => {
    expect(ev.map((e) => e.at)).toEqual(["2026-12-04T22:37:19Z", "2026-12-05T00:32:12Z", "2026-12-08T22:04:02Z"]);
    expect(ev[0]!.sentence).toMatch(/^fwdSOL supply fell 57\.8% in 24 h \(3,669,737 → 1,548,556\)/);
    expect(ev[1]!.sentence).toMatch(/^fwdSOL supply fell 40\.2% in 2 h \(1,548,556 → 925,389\)/);
    expect(ev[2]!.sentence).toMatch(/^fwdSOL supply rose 195\.1% in 24 h \(922,620 → 2,722,614\)/);
    all.push(...ev);
  });
});

describe("wording rule", () => {
  it("never says a company sold", () => {
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const e of all) expect(e.sentence).not.toMatch(FORBIDDEN_WORDS);
  });
});
