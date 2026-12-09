import { serve } from "@hono/node-server";
import { createCg } from "./cg/client.ts";
import { createRpc } from "./chain/rpc.ts";
import { COMPANIES } from "./companies.ts";
import { loadConfig, redactUrl } from "./config.ts";
import { openDb } from "./db/db.ts";
import { createApp } from "./http.ts";
import { commitDay } from "./memo.ts";
import { createRecorder } from "./recorder.ts";
import { createService } from "./service.ts";
import { isoDay } from "./util.ts";

const cfg = loadConfig();
const log = (s: string) => console.log(`${new Date().toISOString()} ${s}`);
const db = openDb(cfg.dbPath);
const rpc = createRpc(cfg.rpcUrl);
const cg = createCg(cfg.cg);
const recorder = createRecorder({ rpc, cg, db, companies: COMPANIES, log });
const svc = createService(db);

const app = createApp(svc, {
  publicUrl: cfg.publicUrl,
  siteUrl: cfg.siteUrl,
  healthExtra: () => ({ rpc: redactUrl(cfg.rpcUrl), coingeckoTier: cfg.cg.tier, coingeckoCalls: cg.callCount(), jobs: cfg.jobs }),
});

serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host }, (info) => {
  log(`stocktake api on http://${cfg.host}:${info.port} (rpc ${redactUrl(cfg.rpcUrl)}, coingecko ${cfg.cg.tier})`);
});

/** Runs `job` now if its last run is older than `everyMs`, then every `everyMs`. */
function schedule(name: string, metaKey: string, everyMs: number, job: () => Promise<unknown>) {
  const run = () =>
    job().catch((e: Error) => {
      log(`${name} failed: ${e.message}`);
    });
  const last = db.getMeta(metaKey);
  const age = last ? Date.now() - Date.parse(last) : Infinity;
  setTimeout(() => {
    void run();
    setInterval(() => void run(), everyMs);
  }, age >= everyMs ? 1000 : everyMs - age);
}

async function dailyCommit() {
  // Commit the previous UTC day once it has closed.
  const day = isoDay(Date.now() - 86_400_000);
  if (db.commitment("day", day)?.status === "posted") return;
  await commitDay(day, { db, rpcUrl: cfg.rpcUrl, keypairPath: cfg.serverKeypairPath, log, getBalance: (a) => rpc.getBalance(a) });
  db.setMeta("last_commit", new Date().toISOString());
}

if (cfg.jobs) {
  schedule("chain snapshot", "last_chain_snapshot", cfg.chainEveryMs, () => recorder.chainSnapshot());
  schedule("coingecko pull", "last_cg_pull", cfg.cgEveryMs, () => recorder.cgPull());
  schedule("price pull", "last_price_pull", cfg.priceEveryMs, () => recorder.pricePull());
  schedule("daily commitment", "last_commit", 6 * 3_600_000, dailyCommit);
} else {
  log("background jobs off (STOCKTAKE_JOBS=off)");
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    db.close();
    process.exit(0);
  });
}
