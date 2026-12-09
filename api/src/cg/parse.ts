import { z } from "zod";

const num = z.number();
const optNum = z.number().nullable().optional();

export const companiesByCoinSchema = z.object({
  total_holdings: num,
  total_value_usd: num,
  market_cap_dominance: num.optional(),
  companies: z.array(
    z.object({
      name: z.string(),
      symbol: z.string(),
      country: z.string().nullable().optional(),
      total_holdings: num,
      total_entry_value_usd: optNum,
      total_current_value_usd: optNum,
      percentage_of_total_supply: optNum,
    }),
  ),
});

export const entitiesListSchema = z.array(
  z.object({ id: z.string(), symbol: z.string().nullable(), name: z.string(), country: z.string().nullable().optional(), figi: z.string().nullable().optional() }),
);

export const entitySchema = z.object({
  id: z.string(),
  name: z.string(),
  symbol: z.string().nullable().optional(),
  figi: z.string().nullable().optional(),
  website_url: z.string().nullable().optional(),
  m_nav: optNum,
  total_treasury_value_usd: optNum,
  holdings: z.array(
    z.object({
      coin_id: z.string(),
      amount: num,
      amount_per_share: optNum,
      current_value_usd: optNum,
      total_entry_value_usd: optNum,
      average_entry_value_usd: optNum,
      holding_amount_change: z.record(z.string(), z.number().nullable()).nullable().optional(),
      holding_change_percentage: z.record(z.string(), z.number().nullable()).nullable().optional(),
    }),
  ),
});

export const txHistorySchema = z.object({
  transactions: z.array(
    z.object({
      date: num,
      source_url: z.string().nullable().optional(),
      coin_id: z.string(),
      type: z.string(),
      holding_net_change: num,
      transaction_value_usd: optNum,
      holding_balance: num,
      average_entry_value_usd: optNum,
    }),
  ),
});

export const holdingChartSchema = z.object({
  holdings: z.array(z.tuple([num, num])),
  holding_value_in_usd: z.array(z.tuple([num, num])).optional(),
});

export const simplePriceSchema = z.record(z.string(), z.object({ usd: num, usd_24h_change: optNum, last_updated_at: optNum }));

export const onchainTokenSchema = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: z.string().nullable().optional(),
      symbol: z.string().nullable().optional(),
      price_usd: z.string().nullable(),
      total_reserve_in_usd: z.string().nullable().optional(),
      volume_usd: z.object({ h24: z.string().nullable().optional() }).partial().nullable().optional(),
      coingecko_coin_id: z.string().nullable().optional(),
    }),
  }),
});

export interface CgHoldingRow {
  entityId: string | null;
  name: string;
  symbol: string;
  sol: number;
  entryValueUsd: number | null;
  currentValueUsd: number | null;
}

/** Joins the by-coin list (no ids) to entity ids by ticker symbol. */
export function parseCompaniesByCoin(raw: unknown, entities: unknown): { totalSol: number; totalUsd: number; rows: CgHoldingRow[] } {
  const p = companiesByCoinSchema.parse(raw);
  const bySymbol = new Map<string, string>();
  for (const e of entitiesListSchema.parse(entities)) if (e.symbol) bySymbol.set(e.symbol.toUpperCase(), e.id);
  return {
    totalSol: p.total_holdings,
    totalUsd: p.total_value_usd,
    rows: p.companies.map((c) => ({
      entityId: bySymbol.get(c.symbol.toUpperCase()) ?? null,
      name: c.name,
      symbol: c.symbol,
      sol: c.total_holdings,
      entryValueUsd: c.total_entry_value_usd ? c.total_entry_value_usd : null,
      currentValueUsd: c.total_current_value_usd ?? null,
    })),
  };
}

export interface CgEntity {
  entityId: string;
  name: string;
  symbol: string | null;
  figi: string | null;
  mNav: number | null;
  sol: number;
  avgEntryUsd: number | null;
  totalEntryUsd: number | null;
  impliedShares: number | null;
  change: Record<string, number | null>;
}

export function parseEntity(raw: unknown, coinId = "solana"): CgEntity {
  const p = entitySchema.parse(raw);
  const h = p.holdings.find((x) => x.coin_id === coinId);
  return {
    entityId: p.id,
    name: p.name,
    symbol: p.symbol ?? null,
    figi: p.figi ?? null,
    mNav: p.m_nav ?? null,
    sol: h?.amount ?? 0,
    // CoinGecko reports 0 or null when it has no cost; both mean "unknown".
    avgEntryUsd: h?.average_entry_value_usd ? h.average_entry_value_usd : null,
    totalEntryUsd: h?.total_entry_value_usd ? h.total_entry_value_usd : null,
    impliedShares: h && h.amount_per_share ? h.amount / h.amount_per_share : null,
    change: h?.holding_amount_change ?? {},
  };
}

export interface CgTx {
  at: string;
  sourceUrl: string | null;
  type: string;
  netChange: number;
  valueUsd: number | null;
  /** value / net change; CoinGecko has no per-transaction price field. */
  impliedPriceUsd: number | null;
  balanceAfter: number;
  avgEntryUsd: number | null;
}

/** Transactions for one coin, newest first. */
export function parseTransactions(raw: unknown, coinId = "solana"): CgTx[] {
  return txHistorySchema
    .parse(raw)
    .transactions.filter((t) => t.coin_id === coinId)
    .sort((a, b) => b.date - a.date)
    .map((t) => {
      const value = t.transaction_value_usd ? t.transaction_value_usd : null;
      return {
        at: new Date(t.date).toISOString(),
        sourceUrl: t.source_url ?? null,
        type: t.type,
        netChange: t.holding_net_change,
        valueUsd: value,
        impliedPriceUsd: value !== null && t.holding_net_change !== 0 ? Math.abs(value / t.holding_net_change) : null,
        balanceAfter: t.holding_balance,
        avgEntryUsd: t.average_entry_value_usd ? t.average_entry_value_usd : null,
      };
    });
}

export interface CgChartPoint {
  at: string;
  sol: number;
  usd: number | null;
}

export function parseHoldingChart(raw: unknown): CgChartPoint[] {
  const p = holdingChartSchema.parse(raw);
  const usd = new Map((p.holding_value_in_usd ?? []).map(([t, v]) => [t, v]));
  return p.holdings
    .map(([t, sol]) => {
      const v = usd.get(t);
      return { at: new Date(t).toISOString(), sol, usd: v ? v : null };
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function parseSimplePrice(raw: unknown, id = "solana"): { usd: number; change24h: number | null; updatedAt: string | null } {
  const p = simplePriceSchema.parse(raw)[id];
  if (!p) throw new Error(`no price for ${id}`);
  return { usd: p.usd, change24h: p.usd_24h_change ?? null, updatedAt: p.last_updated_at ? new Date(p.last_updated_at * 1000).toISOString() : null };
}

export interface OnchainTokenPrice {
  mint: string;
  symbol: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  cgCoinId: string | null;
}

export function parseOnchainToken(raw: unknown): OnchainTokenPrice {
  const a = onchainTokenSchema.parse(raw).data.attributes;
  const f = (s: string | null | undefined) => (s === null || s === undefined ? null : Number(s));
  return {
    mint: a.address,
    symbol: a.symbol ?? null,
    priceUsd: f(a.price_usd),
    reserveUsd: f(a.total_reserve_in_usd),
    volume24hUsd: f(a.volume_usd?.h24),
    cgCoinId: a.coingecko_coin_id ?? null,
  };
}

/** Plain notes on gaps in CoinGecko's data for one entity. */
export function dataQualityNotes(entity: CgEntity | null, txs: CgTx[], chart: CgChartPoint[], nowMs = Date.now()): string[] {
  const notes: string[] = [];
  if (entity && entity.sol > 0 && entity.avgEntryUsd === null) notes.push("CoinGecko has no average cost for this entity.");
  const zeroValue = txs.filter((t) => t.valueUsd === null).length;
  if (txs.length > 0 && zeroValue > 0) notes.push(`${zeroValue} of ${txs.length} CoinGecko transactions carry no USD value.`);
  const zeroUsd = chart.filter((p) => p.sol > 0 && p.usd === null);
  if (zeroUsd.length > 0) notes.push(`holding_chart returns a USD value of 0 for ${zeroUsd.length} point(s) since ${zeroUsd[0]!.at.slice(0, 10)}.`);
  const latest = txs[0];
  if (latest) {
    const ageDays = (nowMs - Date.parse(latest.at)) / 86_400_000;
    if (ageDays > 60) notes.push(`Latest CoinGecko transaction is ${Math.round(ageDays)} days old (${latest.at.slice(0, 10)}).`);
  }
  return notes;
}
