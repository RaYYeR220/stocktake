import { describe, expect, it } from "vitest";
import { parseEntity, parseTransactions } from "../src/cg/parse.ts";
import { cgReported, corrections, observedItems, reconcile } from "../src/reconcile.ts";
import { company, fixture, forwardSnapshot, stkeSnapshot } from "./helpers.ts";

const cgFor = (entity: string) =>
  cgReported(parseEntity(fixture(`cg/entity_${entity}.json`)), parseTransactions(fixture(`cg/tx_${entity}.json`)), null);

describe("observedItems", () => {
  it("counts the fwdSOL pool once and the inferred withdrawer separately", () => {
    const items = observedItems(company("forward"), forwardSnapshot());
    expect(items.map((i) => [i.kind, i.confidence, i.countsTowardTreasury])).toEqual([
      ["lst_pool", "branded", true],
      ["stake", "inferred", true],
    ]);
    expect(items[0]!.sol).toBeCloseTo(2_891_130.44, 2);
    expect(items[0]!.label).toMatch(/2,722,614 fwdSOL at 1\.0619 SOL each/);
    expect(items[1]!.sol).toBeCloseTo(1_252_197.98, 2);
    // The pool withdraw authority's stake is inside the pool total, not listed again.
    expect(items.some((i) => i.account === "3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA")).toBe(false);
  });
});

describe("reconcile", () => {
  it("Forward: reported 8.73M, a third verifiable at company-branded accounts", () => {
    const r = reconcile({ company: company("forward"), cg: cgFor("forward-industries"), snapshot: forwardSnapshot(), observedAtDisclosure: { sol: 3_980_000, basis: "test" } });
    expect(r.reported.latest).toMatchObject({ sol: 8_727_694, from: "filing", asOf: "2026-11-09" });
    expect(r.reported.coingecko).toMatchObject({ sol: 8_727_694, asOf: "2026-11-10" });
    expect(r.observed.verifiableSol).toBeCloseTo(2_891_130.44, 2);
    expect(r.observed.byConfidence.inferred).toBeCloseTo(1_252_197.98, 2);
    expect(r.verifiablePct!).toBeCloseTo(2_891_130.44 / 8_727_694, 6);
    expect(r.upperBoundPct!).toBeCloseTo((2_891_130.44 + 1_252_197.98) / 8_727_694, 6);
    expect(r.deltaSinceDisclosure).toMatchObject({ disclosureDate: "2026-11-09", observedThen: 3_980_000 });
    expect(r.deltaSinceDisclosure!.delta).toBeCloseTo(2_891_130.44 - 3_980_000, 1);
    expect(r.context[0]).toMatchObject({ validator: "Forward Industries", accounts: 428 });
    expect(r.sentences.join(" ")).toMatch(/2\.89M SOL \(33\.1%\) sits at company-published or company-branded accounts/);
    expect(r.sentences.join(" ")).toMatch(/1\.09M SOL less/);
  });

  it("SOL Strategies: an inferred Kamino position is upper bound only", () => {
    const r = reconcile({ company: company("sol-strategies"), cg: cgFor("sol-strategies"), snapshot: stkeSnapshot() });
    expect(r.reported.latest).toMatchObject({ sol: 440_600, from: "filing" });
    expect(r.observed.verifiableSol).toBe(0);
    expect(r.verifiablePct).toBe(0);
    expect(r.observed.byConfidence.inferred).toBeCloseTo(276_948.35, 1);
    expect(r.upperBoundPct!).toBeCloseTo(276_948.35 / 440_600, 4);
  });

  it("companies without accounts say so", () => {
    const r = reconcile({ company: company("upexi"), cg: cgFor("upexi"), snapshot: null });
    expect(r.verifiablePct).toBeNull();
    expect(r.reported.latest).toMatchObject({ sol: 2_360_265, from: "filing" });
  });

  it("prefers CoinGecko when its entry is newer than the registry filing", () => {
    const c = { ...company("defi-development"), latestDisclosure: { ...company("defi-development").latestDisclosure!, asOf: "2026-10-01" } };
    const r = reconcile({ company: c, cg: { sol: 2_600_948, asOf: "2026-11-02", sourceUrl: "u", receipt: null }, snapshot: null });
    expect(r.reported.latest).toMatchObject({ from: "coingecko", sol: 2_600_948 });
  });
});

describe("corrections", () => {
  it("flags stale CoinGecko holdings more than 5% off the latest filing", () => {
    const stke = corrections(company("sol-strategies"), cgFor("sol-strategies"), null);
    expect(stke).toHaveLength(1);
    expect(stke[0]!.diffPct).toBeCloseTo((533_040 - 440_600) / 440_600, 6);
    expect(stke[0]!.coingecko.asOf).toBe("2026-03-31");
    expect(stke[0]!.other.url).toBe("https://newsfilecorp.com/release/327495/");
    expect(stke[0]!.sentence).toBe("CoinGecko lists 533,040 SOL for SOL Strategies (latest entry 2026-03-31); its 2026-12-05 disclosure says 440,600 SOL, 21.0% lower.");
    const upxi = corrections(company("upexi"), cgFor("upexi"), null);
    expect(upxi[0]!.diffPct).toBeCloseTo((2_173_204 - 2_360_265) / 2_360_265, 6);
    expect(upxi[0]!.sentence).toMatch(/7\.9% higher/);
  });

  it("leaves matching or near entries alone", () => {
    expect(corrections(company("forward"), cgFor("forward-industries"), null)).toEqual([]);
    expect(corrections(company("defi-development"), cgFor("defi-dev"), null)).toEqual([]);
    expect(corrections(company("solana-company"), cgFor("solana-company"), null)).toEqual([]);
  });

  it("flags CoinGecko below what company-branded accounts already hold", () => {
    const rec = reconcile({ company: company("forward"), cg: null, snapshot: forwardSnapshot() });
    const out = corrections(company("forward"), { sol: 1_000_000, asOf: "2026-12-01", sourceUrl: null, receipt: null }, rec);
    expect(out.map((c) => c.kind)).toContain("holdings_vs_chain");
  });
});
