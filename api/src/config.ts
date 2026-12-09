export type CgTier = "pro" | "demo" | "public";

export interface CgConfig {
  tier: CgTier;
  base: string;
  /** Base for onchain (GeckoTerminal) endpoints, including any /onchain prefix. */
  onchainBase: string;
  keyHeader: string | null;
  key: string | null;
  /** Minimum spacing between request starts. */
  minGapMs: number;
  /** First 429 backoff; doubles per retry. */
  backoffMs: number;
}

export interface Config {
  port: number;
  host: string;
  dbPath: string;
  rpcUrl: string;
  cg: CgConfig;
  serverKeypairPath: string;
  publicUrl: string;
  /** The website, for links in the RSS feed. */
  siteUrl?: string;
  jobs: boolean;
  chainEveryMs: number;
  cgEveryMs: number;
  priceEveryMs: number;
}

const PRO = "https://pro-api.coingecko.com/api/v3";
const PUBLIC = "https://api.coingecko.com/api/v3";
const GECKOTERMINAL = "https://api.geckoterminal.com/api/v2";

function num(v: string | undefined, fallback: number): number {
  const n = v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function cgConfig(env: Record<string, string | undefined>): CgConfig {
  const pro = env.CG_API_KEY?.trim();
  if (pro) return { tier: "pro", base: PRO, onchainBase: `${PRO}/onchain`, keyHeader: "x-cg-pro-api-key", key: pro, minGapMs: 150, backoffMs: 2000 };
  const demo = env.CG_DEMO_KEY?.trim();
  if (demo) return { tier: "demo", base: PUBLIC, onchainBase: `${PUBLIC}/onchain`, keyHeader: "x-cg-demo-api-key", key: demo, minGapMs: 2100, backoffMs: 10_000 };
  // Keyless: the public API answers about one call every 8 s before it starts returning 429s.
  return { tier: "public", base: PUBLIC, onchainBase: GECKOTERMINAL, keyHeader: null, key: null, minGapMs: Math.max(8000, num(env.CG_PUBLIC_GAP_MS, 8500)), backoffMs: 22_000 };
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const port = num(env.PORT, 8081);
  return {
    port,
    host: env.HOST || "127.0.0.1",
    dbPath: env.DB_PATH || "data/stocktake.sqlite",
    rpcUrl: env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    cg: cgConfig(env),
    serverKeypairPath: env.SERVER_KEYPAIR_PATH || "",
    publicUrl: env.PUBLIC_URL || `http://127.0.0.1:${port}`,
    siteUrl: env.SITE_URL || undefined,
    jobs: env.STOCKTAKE_JOBS !== "off",
    chainEveryMs: num(env.CHAIN_EVERY_MS, 3_600_000),
    cgEveryMs: num(env.CG_EVERY_MS, 86_400_000),
    priceEveryMs: num(env.PRICE_EVERY_MS, 3_600_000),
  };
}

/** RPC URL with any api-key query value hidden, for logs and /v1/health. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/key|token|secret/i.test(k)) u.searchParams.set(k, "***");
    return u.toString();
  } catch {
    return "invalid-url";
  }
}
