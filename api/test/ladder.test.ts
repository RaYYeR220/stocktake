import { describe, expect, it } from "vitest";
import { COMPANIES, SOL_USD_2026_11_16 } from "../src/companies.ts";
import { ladder, ladderRow, legFromKamino, legsByPrice, legsFromLoan, triggerPrice, undisclosedLoans, type LadderLeg } from "../src/ladder.ts";
import { company, kaminoHealth } from "./helpers.ts";

const loan = (cid: string, id: string) => company(cid).loans.find((l) => l.id === id)!;

describe("trigger prices from filings", () => {
  it("is loan x ratio / collateral", () => {
    expect(triggerPrice(100, 1.5, 10)).toBe(15);
  });

  it("Galaxy: margin call $50.75 and urgent call $39.67 on Aug 3 collateral", () => {
    const legs = legsFromLoan("forward", loan("forward", "forward-galaxy"));
    expect(legs.map((l) => +l.triggerPriceUsd.toFixed(2))).toEqual([50.75, 39.67]);
    expect(legs.every((l) => l.level === "soft" && l.sol === 4_114_000 && l.confidence === "published")).toBe(true);
    expect(legs[0]!.computation).toBe("$120,000,000 x 174.0% / 4,114,000 SOL = $50.75");
    expect(legs[0]!.assumptionBased).toBe(true);
    expect(legs[0]!.assumptions.join(" ")).toMatch(/first \$40M/);
  });

  it("Erebor: computed collateral, so the legs are inferred", () => {
    const legs = legsFromLoan("forward", loan("forward", "forward-erebor"));
    // Collateral was assumed posted at 65% LTV, so each trigger is the draw price scaled by 65/LTV.
    expect(legs[0]!.triggerPriceUsd).toBeCloseTo((SOL_USD_2026_11_16 * 0.65) / 0.75, 0);
    expect(legs.map((l) => l.level)).toEqual(["soft", "soft", "hard"]);
    expect(legs.every((l) => l.confidence === "inferred")).toBe(true);
    expect(legs[0]!.assumptions.join(" ")).toMatch(/Not disclosed/);
  });

  it("SOL Strategies' disclosed Kamino loan liquidates near $27.91", () => {
    const [leg] = legsFromLoan("sol-strategies", loan("sol-strategies", "stke-kamino-dec"));
    expect(leg!.triggerPriceUsd).toBeCloseTo(27.91, 2);
    expect(leg!.level).toBe("hard");
  });

  it("lists loans it cannot place, with the reason", () => {
    const u = undisclosedLoans(COMPANIES);
    expect(u.find((x) => x.loanId === "upexi-bitgo")?.reason).toBe("trigger ratios disclosed, collateral amount not disclosed");
    expect(u.find((x) => x.loanId === "dfdv-defi-financing")?.reason).toBe("no SOL-price trigger disclosed");
    expect(u.find((x) => x.loanId === "hsdt-maple")).toBeDefined();
    expect(u.find((x) => x.loanId === "forward-galaxy")).toBeUndefined();
  });
});

describe("ladder", () => {
  const kamino = legFromKamino("sol-strategies", kaminoHealth().health, "inferred", company("sol-strategies").kamino[0]!.source)!;
  const legs: LadderLeg[] = legsByPrice([
    ...COMPANIES.flatMap((c) => c.loans.flatMap((l) => legsFromLoan(c.id, l))),
    kamino,
  ]);

  it("orders legs from the first to bite", () => {
    for (let i = 1; i < legs.length; i++) expect(legs[i - 1]!.triggerPriceUsd).toBeGreaterThanOrEqual(legs[i]!.triggerPriceUsd);
  });

  it("places the live Kamino leg at its liquidation price", () => {
    expect(kamino.triggerPriceUsd).toBeCloseTo(50.56, 2);
    expect(kamino.sol).toBeCloseTo(276_948, 0);
    expect(kamino.basis).toBe("live_onchain");
  });

  it("counts each collateral pool once, hard over soft", () => {
    const erebor = legs.filter((l) => l.group === "forward-erebor");
    const capPrice = erebor.find((l) => l.level === "hard")!.triggerPriceUsd;
    const above = ladderRow(erebor, capPrice + 1);
    expect(above.softSol).toBeCloseTo(erebor[0]!.sol, 0);
    expect(above.hardSol).toBe(0);
    const below = ladderRow(erebor, capPrice - 1);
    expect(below.hardSol).toBeCloseTo(erebor[0]!.sol, 0);
    expect(below.softSol).toBe(0);
    expect(below.totalSol).toBe(below.hardSol);
  });

  it("is monotonic: lower prices never free less SOL", () => {
    const rows = ladder(legs);
    expect(rows[0]!.priceUsd).toBe(20);
    expect(rows.at(-1)!.priceUsd).toBe(200);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.totalSol).toBeGreaterThanOrEqual(rows[i]!.totalSol);
    const at20 = rows[0]!;
    expect(at20.byCompany["forward"]!.totalSol).toBeCloseTo(4_114_000 + legs.find((l) => l.group === "forward-erebor")!.sol, 0);
    expect(at20.byCompany["sol-strategies"]!.hardSol).toBeCloseTo(43_000 + kamino.sol, 0);
    expect(at20.totalExcludingInferredSol).toBeCloseTo(4_114_000 + 43_000, 0);
    expect(rows.at(-1)!.totalSol).toBe(0);
  });
});
