import type { CgConfig } from "../config.ts";
import { sha256Hex, sleep } from "../util.ts";

/** Where a CoinGecko-derived number came from. The URL never carries the API key (it travels in a header). */
export interface Receipt {
  id: string;
  endpoint: string;
  url: string;
  fetchedAt: string;
  bodySha256: string;
}

export interface CgResult<T> {
  data: T;
  receipt: Receipt;
  /** Raw response body, kept so snapshots can be re-parsed later. */
  body: string;
}

export class CgError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = new.target.name;
  }
}
export class CgNotFound extends CgError {}
export class CgRateLimited extends CgError {}
export class CgForbidden extends CgError {}

export interface CgDeps {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

type Query = Record<string, string | number | undefined>;

export function buildUrl(base: string, path: string, query: Query = {}): string {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v)).replace(/%2C/g, ",")}`)
    .join("&");
  return `${base}${path}${qs ? `?${qs}` : ""}`;
}

export function createCg(cfg: CgConfig, deps: CgDeps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const wait = deps.sleep ?? sleep;
  const maxRetries = deps.maxRetries ?? 4;
  let lastStart = -Infinity;
  let queue: Promise<void> = Promise.resolve();
  let calls = 0;

  // Serialize request starts so consecutive calls keep the tier's spacing.
  function slot(): Promise<void> {
    const next = queue.then(async () => {
      const gap = lastStart + cfg.minGapMs - now();
      if (gap > 0) await wait(gap);
      lastStart = now();
    });
    queue = next.catch(() => {});
    return next;
  }

  async function get<T>(base: string, path: string, endpoint: string, query: Query = {}, withKey = true): Promise<CgResult<T>> {
    const url = buildUrl(base, path, query);
    const headers: Record<string, string> = { accept: "application/json" };
    if (withKey && cfg.keyHeader && cfg.key) headers[cfg.keyHeader] = cfg.key;
    for (let attempt = 0; ; attempt++) {
      await slot();
      calls++;
      let res: Response;
      try {
        res = await doFetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        if (attempt < 2) {
          await wait(cfg.backoffMs);
          continue;
        }
        throw new CgError(`network error on ${endpoint}: ${(e as Error).message}`);
      }
      if (res.status === 429) {
        if (attempt >= maxRetries) throw new CgRateLimited(`rate limited: ${endpoint}`, 429);
        await wait(cfg.backoffMs * 2 ** Math.min(attempt, 3));
        continue;
      }
      if (res.status === 404) throw new CgNotFound(`not found: ${endpoint}`, 404);
      if (res.status === 401 || res.status === 403) {
        const text = await res.text().catch(() => "");
        throw new CgForbidden(`CoinGecko ${res.status} on ${endpoint}: ${text.slice(0, 200)}`, res.status);
      }
      if (!res.ok) {
        if (res.status >= 500 && attempt < 2) {
          await wait(cfg.backoffMs);
          continue;
        }
        throw new CgError(`CoinGecko ${res.status} on ${endpoint}`, res.status);
      }
      const body = await res.text();
      const fetchedAt = new Date(now()).toISOString();
      const bodySha256 = sha256Hex(body);
      return {
        data: JSON.parse(body) as T,
        body,
        receipt: { id: sha256Hex(url + fetchedAt).slice(0, 16), endpoint, url, fetchedAt, bodySha256 },
      };
    }
  }

  const api = (path: string, endpoint: string, query?: Query) => get<unknown>(cfg.base, path, endpoint, query);
  const onchain = (path: string, endpoint: string, query?: Query) =>
    // GeckoTerminal's own public API takes no CoinGecko key.
    get<unknown>(cfg.onchainBase, path, endpoint, query, cfg.tier !== "public");

  return {
    tier: cfg.tier,
    callCount: () => calls,
    /** Every public company CoinGecko tracks, with entity ids (join key for the by-coin list). */
    entitiesList: (page = 1) => api("/entities/list", "/entities/list", { entity_type: "company", per_page: 250, page }),
    /** Companies holding a coin. Rows carry symbol but no entity id. */
    companiesByCoin: (coinId = "solana") =>
      api(`/companies/public_treasury/${coinId}`, "/companies/public_treasury/{coin_id}", { per_page: 250, order: "total_holdings_usd_desc" }),
    entity: (entityId: string) =>
      api(`/public_treasury/${entityId}`, "/public_treasury/{entity_id}", {
        holding_amount_change: "7d,30d,90d",
        holding_change_percentage: "7d,30d,90d",
      }),
    holdingChart: (entityId: string, coinId = "solana", days: 7 | 14 | 30 | 90 | 180 | 365 = 365) =>
      api(`/public_treasury/${entityId}/${coinId}/holding_chart`, "/public_treasury/{entity_id}/{coin_id}/holding_chart", { days }),
    transactionHistory: (entityId: string, coinId = "solana") =>
      api(`/public_treasury/${entityId}/transaction_history`, "/public_treasury/{entity_id}/transaction_history", {
        per_page: 250,
        order: "date_desc",
        coin_ids: coinId,
      }),
    simplePrice: (ids: string[] = ["solana"]) =>
      api("/simple/price", "/simple/price", { ids: ids.join(","), vs_currencies: "usd", include_24hr_change: "true", include_last_updated_at: "true" }),
    coinHistory: (coinId: string, ddmmyyyy: string) =>
      api(`/coins/${coinId}/history`, "/coins/{id}/history", { date: ddmmyyyy, localization: "false" }),
    /** Onchain token data (price, reserve, volume) for Solana mints. */
    onchainToken: (mint: string) => onchain(`/networks/solana/tokens/${mint}`, "/onchain/networks/solana/tokens/{address}"),
  };
}

export type Cg = ReturnType<typeof createCg>;
