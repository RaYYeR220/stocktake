import { describe, expect, it } from "vitest";
import { decodeObligation, obligationHealth, type Obligation, type Reserve } from "../src/chain/kamino.ts";
import { KAMINO_MAIN_MARKET } from "../src/companies.ts";
import { fixture, kaminoHealth } from "./helpers.ts";

describe("klend obligation layout (2qEaRf…, verified against the live account)", () => {
  const { ob, reserves, health } = kaminoHealth();

  it("decodes market, owner and legs", () => {
    expect(ob.lendingMarket).toBe(KAMINO_MAIN_MARKET);
    expect(ob.owner).toBe("5UWjh6mWsfwcFfK3TLkXJtDQN1GeE2yvM9GL7QQgWbfN");
    expect(ob.deposits.map((d) => d.reserve)).toEqual(["d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q"]);
    expect(ob.borrows.map((b) => b.reserve)).toEqual(["2gc9Dm1eB6UgVYFBUN9bWks6Kes9PbWSaPaa9DqyvEiN"]);
    expect(ob.elevationGroup).toBe(0);
    expect(ob.hasDebt).toBe(true);
    // The program's own ratios at its last refresh: 74% max LTV, 80% liquidation LTV.
    expect(ob.allowedBorrowValueUsd / ob.depositedValueUsd).toBeCloseTo(0.74, 4);
    expect(ob.unhealthyBorrowValueUsd / ob.depositedValueUsd).toBeCloseTo(0.8, 4);
  });

  it("decodes reserves", () => {
    const sol = reserves.get("d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q")!;
    expect(sol.lendingMarket).toBe(KAMINO_MAIN_MARKET);
    expect(sol.liquidityMint).toBe("So11111111111111111111111111111111111111112");
    expect(sol.mintDecimals).toBe(9);
    expect(sol.loanToValuePct).toBe(74);
    expect(sol.liquidationThresholdPct).toBe(80);
    expect(sol.marketPriceUsd).toBeCloseTo(59.93, 2);
    const pyusd = reserves.get("2gc9Dm1eB6UgVYFBUN9bWks6Kes9PbWSaPaa9DqyvEiN")!;
    expect(pyusd.liquidityMint).toBe("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo");
    expect(pyusd.mintDecimals).toBe(6);
  });

  it("agrees with Kamino's own API within 0.1%", () => {
    const api = fixture("kamino/api_user_obligations.json")[0].refreshedStats;
    expect(health.ltv).toBeCloseTo(Number(api.loanToValue), 3);
    expect(health.liquidationLtv).toBeCloseTo(Number(api.liquidationLtv), 6);
    expect(Math.abs(health.depositValueUsd / Number(api.userTotalDeposit) - 1)).toBeLessThan(0.001);
    expect(Math.abs(health.debtValueUsd / Number(api.userTotalBorrow) - 1)).toBeLessThan(0.001);
  });

  it("values the position and solves the liquidation price", () => {
    expect(health.collateralSol).toBeCloseTo(276_948.35, 1);
    expect(health.deposits[0]!.symbol).toBe("SOL");
    expect(health.borrows[0]!.symbol).toBe("PYUSD");
    expect(health.liquidationPriceUsd!).toBeCloseTo(health.debtValueUsd / (health.collateralSol * 0.8), 6);
    expect(health.liquidationPriceUsd!).toBeCloseTo(50.56, 2);
    expect(health.healthRatio).toBeCloseTo(health.ltv / 0.8, 9);
    expect(health.distanceToLiquidation!).toBeCloseTo(1 - 50.5606 / 59.9268, 3);
  });

  it("holds non-SOL collateral at its USD value", () => {
    const usdcReserve: Reserve = {
      ...reserves.get("2gc9Dm1eB6UgVYFBUN9bWks6Kes9PbWSaPaa9DqyvEiN")!,
      address: "usdc-reserve",
      liquidityMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      marketPriceUsd: 1,
      liquidationThresholdPct: 90,
      collateralSupply: 1_000_000n,
      availableAmount: 1_000_000n,
      borrowedAmountRaw: 0,
      accumulatedProtocolFees: 0,
      accumulatedReferrerFees: 0,
      pendingReferrerFees: 0,
    };
    const both = new Map(reserves);
    both.set("usdc-reserve", usdcReserve);
    const mixed: Obligation = { ...ob, deposits: [...ob.deposits, { reserve: "usdc-reserve", depositedCollateral: 1_000_000_000_000n, marketValueUsdAtRefresh: 1_000_000 }] };
    const h = obligationHealth("x", mixed, both);
    // $1M USDC at 90% covers $0.9M of debt, so SOL has to cover less.
    expect(h.liquidationPriceUsd!).toBeCloseTo((health.debtValueUsd - 900_000) / (health.collateralSol * 0.8), 4);
    expect(h.notes.join(" ")).toMatch(/non-SOL collateral/);
  });

  it("rejects short accounts", () => {
    expect(() => decodeObligation(new Uint8Array(100))).toThrow(/too short/);
  });
});
