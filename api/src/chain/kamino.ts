import { pubkeyAt, SYSTEM_PROGRAM } from "../util.ts";
import type { Rpc } from "./rpc.ts";

export const KLEND_PROGRAM = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";
const SF = 2 ** 60;

/** Mints whose price moves with SOL (SOL itself and liquid staking tokens). */
export const SOL_LINKED_MINTS: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: "JitoSOL",
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: "mSOL",
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: "bSOL",
  jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: "JupSOL",
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm": "INF",
  stke7uu3fXHsGqKVVjKnkmj65LRPVrqr4bLG2SJg7rh: "STKESOL",
  sctmB7GPi5L2Q5G9tUSzXvhZ4YiDMEGcRov9KfArQpx: "dfdvSOL",
  cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm: "fwdSOL",
};

const KNOWN_MINTS: Record<string, string> = {
  ...SOL_LINKED_MINTS,
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "PYUSD",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};

function u128(v: DataView, o: number): bigint {
  return v.getBigUint64(o, true) + (v.getBigUint64(o + 8, true) << 64n);
}
/** Scaled fraction (60 fractional bits) stored as u128. */
const sf = (v: DataView, o: number) => Number(u128(v, o)) / SF;
/** BigFractionBytes: [u64; 4] little-endian limbs, 60 fractional bits. */
function bsf(v: DataView, o: number): number {
  let x = 0n;
  for (let i = 3; i >= 0; i--) x = (x << 64n) + v.getBigUint64(o + i * 8, true);
  return Number(x) / SF;
}

export interface ObligationDeposit {
  reserve: string;
  depositedCollateral: bigint;
  marketValueUsdAtRefresh: number;
}

export interface ObligationBorrow {
  reserve: string;
  cumulativeBorrowRate: number;
  borrowedAmountRaw: number;
  marketValueUsdAtRefresh: number;
  borrowFactorAdjustedValueAtRefresh: number;
}

export interface Obligation {
  lastUpdateSlot: bigint;
  stale: boolean;
  lendingMarket: string;
  owner: string;
  deposits: ObligationDeposit[];
  borrows: ObligationBorrow[];
  depositedValueUsd: number;
  borrowFactorAdjustedDebtUsd: number;
  borrowedAssetsMarketValueUsd: number;
  allowedBorrowValueUsd: number;
  unhealthyBorrowValueUsd: number;
  elevationGroup: number;
  hasDebt: boolean;
}

/**
 * klend Obligation (zero-copy, 3344 bytes):
 *   8 tag u64, 16 last_update {slot u64, stale u8, price_status u8, pad[6]}
 *  32 lending_market, 64 owner
 *  96 deposits[8] x 136: reserve Pubkey, deposited_amount u64, market_value_sf u128, borrowed_against u64, pad[9]u64
 * 1184 lowest_reserve_deposit_liquidation_ltv u64, 1192 deposited_value_sf u128
 * 1208 borrows[5] x 200: reserve Pubkey, cumulative_borrow_rate_bsf [u64;4]+pad[2], pad u64,
 *      borrowed_amount_sf u128 (+88), market_value_sf (+104), bf_adjusted_market_value_sf (+120), ...
 * 2208 bf_adjusted_debt_value_sf, 2224 borrowed_assets_market_value_sf, 2240 allowed_borrow_value_sf,
 * 2256 unhealthy_borrow_value_sf, 2272 deposits_asset_tiers[8], 2280 borrows_asset_tiers[5],
 * 2285 elevation_group u8, 2287 has_debt u8
 */
export function decodeObligation(data: Uint8Array): Obligation {
  if (data.length < 2336) throw new Error(`obligation account too short: ${data.length} bytes`);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const deposits: ObligationDeposit[] = [];
  for (let i = 0; i < 8; i++) {
    const o = 96 + i * 136;
    const reserve = pubkeyAt(data, o);
    if (reserve === SYSTEM_PROGRAM) continue;
    deposits.push({ reserve, depositedCollateral: v.getBigUint64(o + 32, true), marketValueUsdAtRefresh: sf(v, o + 40) });
  }
  const borrows: ObligationBorrow[] = [];
  for (let i = 0; i < 5; i++) {
    const o = 1208 + i * 200;
    const reserve = pubkeyAt(data, o);
    if (reserve === SYSTEM_PROGRAM) continue;
    borrows.push({
      reserve,
      cumulativeBorrowRate: bsf(v, o + 32),
      borrowedAmountRaw: sf(v, o + 88),
      marketValueUsdAtRefresh: sf(v, o + 104),
      borrowFactorAdjustedValueAtRefresh: sf(v, o + 120),
    });
  }
  return {
    lastUpdateSlot: v.getBigUint64(16, true),
    stale: data[24] !== 0,
    lendingMarket: pubkeyAt(data, 32),
    owner: pubkeyAt(data, 64),
    deposits,
    borrows,
    depositedValueUsd: sf(v, 1192),
    borrowFactorAdjustedDebtUsd: sf(v, 2208),
    borrowedAssetsMarketValueUsd: sf(v, 2224),
    allowedBorrowValueUsd: sf(v, 2240),
    unhealthyBorrowValueUsd: sf(v, 2256),
    elevationGroup: data[2285]!,
    hasDebt: data[2287] !== 0,
  };
}

export interface Reserve {
  address: string;
  lendingMarket: string;
  lastUpdateSlot: bigint;
  liquidityMint: string;
  mintDecimals: number;
  availableAmount: bigint;
  borrowedAmountRaw: number;
  /** Kamino's oracle price in USD at the reserve's last refresh. */
  marketPriceUsd: number;
  marketPriceUpdatedAt: number;
  cumulativeBorrowRate: number;
  accumulatedProtocolFees: number;
  accumulatedReferrerFees: number;
  pendingReferrerFees: number;
  collateralMint: string;
  collateralSupply: bigint;
  loanToValuePct: number;
  liquidationThresholdPct: number;
}

/**
 * klend Reserve (8624 bytes). Liquidity block at 128: mint, supply_vault, fee_vault,
 * available_amount u64 (224), borrowed_amount_sf (232), market_price_sf (248),
 * market_price_last_updated_ts (264), mint_decimals (272), cumulative_borrow_rate_bsf (296),
 * accumulated_protocol_fees_sf (344), accumulated_referrer_fees_sf (360), pending_referrer_fees_sf (376).
 * Collateral block at 2560: mint, mint_total_supply u64 (2592).
 * Config at 4856: ..., loan_to_value_pct (4872), liquidation_threshold_pct (4873).
 */
export function decodeReserve(addr: string, data: Uint8Array): Reserve {
  if (data.length < 4880) throw new Error(`reserve account too short: ${data.length} bytes`);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    address: addr,
    lendingMarket: pubkeyAt(data, 32),
    lastUpdateSlot: v.getBigUint64(16, true),
    liquidityMint: pubkeyAt(data, 128),
    availableAmount: v.getBigUint64(224, true),
    borrowedAmountRaw: sf(v, 232),
    marketPriceUsd: sf(v, 248),
    marketPriceUpdatedAt: Number(v.getBigUint64(264, true)),
    mintDecimals: Number(v.getBigUint64(272, true)),
    cumulativeBorrowRate: bsf(v, 296),
    accumulatedProtocolFees: sf(v, 344),
    accumulatedReferrerFees: sf(v, 360),
    pendingReferrerFees: sf(v, 376),
    collateralMint: pubkeyAt(data, 2560),
    collateralSupply: v.getBigUint64(2592, true),
    loanToValuePct: data[4872]!,
    liquidationThresholdPct: data[4873]!,
  };
}

/** Underlying tokens per collateral (cToken) unit. */
export function collateralExchangeRate(r: Reserve): number {
  const totalLiquidity =
    Number(r.availableAmount) + r.borrowedAmountRaw - r.accumulatedProtocolFees - r.accumulatedReferrerFees - r.pendingReferrerFees;
  const supply = Number(r.collateralSupply);
  return supply > 0 ? totalLiquidity / supply : 1;
}

export interface PositionLeg {
  reserve: string;
  mint: string;
  symbol: string | null;
  amount: number;
  priceUsd: number;
  valueUsd: number;
}

export interface ObligationHealth {
  address: string;
  owner: string;
  market: string;
  deposits: Array<PositionLeg & { solLinked: boolean; liquidationThresholdPct: number; maxLtvPct: number }>;
  borrows: PositionLeg[];
  depositValueUsd: number;
  debtValueUsd: number;
  /** Borrow-factor-adjusted debt / deposits. */
  ltv: number;
  /** Debt level (as a share of deposits) at which the obligation becomes liquidatable. */
  liquidationLtv: number;
  maxLtv: number;
  /** ltv / liquidationLtv: 1 or more means liquidatable. */
  healthRatio: number;
  /** SOL-equivalent amount of SOL-linked collateral. */
  collateralSol: number;
  solPriceUsd: number;
  /** SOL price at which the obligation reaches its liquidation LTV, holding non-SOL legs fixed. */
  liquidationPriceUsd: number | null;
  distanceToLiquidation: number | null;
  lastRefreshSlot: number;
  elevationGroup: number;
  priceSource: "kamino_reserve_oracle";
  notes: string[];
}

/**
 * Values an obligation at current reserve state. Collateral is converted from
 * cTokens with each reserve's exchange rate, debt is accrued with the reserve's
 * current cumulative borrow rate, and both are priced with Kamino's own oracle
 * price stored in the reserve.
 */
export function obligationHealth(obAddress: string, ob: Obligation, reserves: Map<string, Reserve>, solPriceOverride?: number): ObligationHealth {
  const notes: string[] = [];
  const solReserve = [...reserves.values()].find((r) => r.liquidityMint === "So11111111111111111111111111111111111111112");
  const solPrice = solPriceOverride ?? solReserve?.marketPriceUsd ?? NaN;

  const deposits = ob.deposits.map((d) => {
    const r = reserves.get(d.reserve);
    if (!r) throw new Error(`missing reserve ${d.reserve}`);
    const amount = (Number(d.depositedCollateral) * collateralExchangeRate(r)) / 10 ** r.mintDecimals;
    const valueUsd = amount * r.marketPriceUsd;
    return {
      reserve: d.reserve,
      mint: r.liquidityMint,
      symbol: KNOWN_MINTS[r.liquidityMint] ?? null,
      amount,
      priceUsd: r.marketPriceUsd,
      valueUsd,
      solLinked: r.liquidityMint in SOL_LINKED_MINTS,
      liquidationThresholdPct: r.liquidationThresholdPct,
      maxLtvPct: r.loanToValuePct,
    };
  });

  let debtBf = 0;
  const borrows = ob.borrows.map((b) => {
    const r = reserves.get(b.reserve);
    if (!r) throw new Error(`missing reserve ${b.reserve}`);
    const accrual = b.cumulativeBorrowRate > 0 ? r.cumulativeBorrowRate / b.cumulativeBorrowRate : 1;
    const amount = (b.borrowedAmountRaw * accrual) / 10 ** r.mintDecimals;
    const valueUsd = amount * r.marketPriceUsd;
    const bf = b.marketValueUsdAtRefresh > 0 ? b.borrowFactorAdjustedValueAtRefresh / b.marketValueUsdAtRefresh : 1;
    debtBf += valueUsd * bf;
    return { reserve: b.reserve, mint: r.liquidityMint, symbol: KNOWN_MINTS[r.liquidityMint] ?? null, amount, priceUsd: r.marketPriceUsd, valueUsd };
  });

  const depositValueUsd = deposits.reduce((s, d) => s + d.valueUsd, 0);
  const debtValueUsd = borrows.reduce((s, b) => s + b.valueUsd, 0);
  let liqLimit = deposits.reduce((s, d) => s + (d.valueUsd * d.liquidationThresholdPct) / 100, 0);
  let maxLimit = deposits.reduce((s, d) => s + (d.valueUsd * d.maxLtvPct) / 100, 0);
  if (ob.elevationGroup !== 0 && ob.depositedValueUsd > 0) {
    // Elevation groups carry their own thresholds; use the ratio the program last wrote.
    const liqRatio = ob.unhealthyBorrowValueUsd / ob.depositedValueUsd;
    liqLimit = depositValueUsd * liqRatio;
    maxLimit = depositValueUsd * (ob.allowedBorrowValueUsd / ob.depositedValueUsd);
    notes.push(`elevation group ${ob.elevationGroup}: thresholds taken from the obligation's last refresh`);
  }

  const ltv = depositValueUsd > 0 ? debtBf / depositValueUsd : 0;
  const liquidationLtv = depositValueUsd > 0 ? liqLimit / depositValueUsd : 0;
  const maxLtv = depositValueUsd > 0 ? maxLimit / depositValueUsd : 0;

  // Solve sum_sol(amount * ratio * P * lt) + sum_other(value * lt) = debt for P.
  const ltScale = liquidationLtv > 0 && liqLimit > 0 ? liqLimit / deposits.reduce((s, d) => s + (d.valueUsd * d.liquidationThresholdPct) / 100, 0) : 1;
  let solTerm = 0;
  let otherTerm = 0;
  let collateralSol = 0;
  for (const d of deposits) {
    const lt = (d.liquidationThresholdPct / 100) * (Number.isFinite(ltScale) ? ltScale : 1);
    if (d.solLinked && solPrice > 0) {
      const solEq = d.amount * (d.priceUsd / solPrice);
      collateralSol += solEq;
      solTerm += solEq * lt;
    } else {
      otherTerm += d.valueUsd * lt;
    }
  }
  let liquidationPriceUsd: number | null = null;
  if (solTerm > 0 && debtBf > 0) liquidationPriceUsd = Math.max(0, (debtBf - otherTerm) / solTerm);
  if (deposits.some((d) => !d.solLinked)) notes.push("non-SOL collateral held at its current USD value in the liquidation price");

  return {
    address: obAddress,
    owner: ob.owner,
    market: ob.lendingMarket,
    deposits,
    borrows,
    depositValueUsd,
    debtValueUsd,
    ltv,
    liquidationLtv,
    maxLtv,
    healthRatio: liquidationLtv > 0 ? ltv / liquidationLtv : 0,
    collateralSol,
    solPriceUsd: solPrice,
    liquidationPriceUsd,
    distanceToLiquidation: liquidationPriceUsd !== null && solPrice > 0 ? 1 - liquidationPriceUsd / solPrice : null,
    lastRefreshSlot: Number(ob.lastUpdateSlot),
    elevationGroup: ob.elevationGroup,
    priceSource: "kamino_reserve_oracle",
    notes,
  };
}

const fromB64 = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

/** Reads an obligation and its reserves, and values it. */
export async function kaminoObligation(rpc: Rpc, obAddress: string, solPriceOverride?: number): Promise<ObligationHealth> {
  const acc = await rpc.getAccountBase64(obAddress);
  if (!acc) throw new Error(`obligation ${obAddress} not found`);
  if (acc.owner !== KLEND_PROGRAM) throw new Error(`${obAddress} is not owned by klend`);
  const ob = decodeObligation(fromB64(acc.data[0]));
  const keys = [...new Set([...ob.deposits.map((d) => d.reserve), ...ob.borrows.map((b) => b.reserve)])];
  const accs = keys.length ? await rpc.getMultipleBase64(keys) : [];
  const reserves = new Map<string, Reserve>();
  keys.forEach((k, i) => {
    const a = accs[i];
    if (a) reserves.set(k, decodeReserve(k, fromB64(a.data[0])));
  });
  return obligationHealth(obAddress, ob, reserves, solPriceOverride);
}
