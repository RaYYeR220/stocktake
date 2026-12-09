/** Rebuilds LST supply history: `pnpm backfill [symbol ...] [--since 2026-09-01]`. */
import { backfillLst, bigMoves, dailyCloses, reconstructSeries } from "../backfill.ts";
import { createRpc } from "../chain/rpc.ts";
import { COMPANIES } from "../companies.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { BACKFILL_SINCE } from "../recorder.ts";
import { isoDay } from "../util.ts";

const args = process.argv.slice(2);
const sinceIdx = args.indexOf("--since");
const sinceMs = sinceIdx >= 0 ? Date.parse(`${args[sinceIdx + 1]}T00:00:00Z`) : BACKFILL_SINCE;
const wanted = args.filter((a, i) => !a.startsWith("--") && (sinceIdx < 0 || i !== sinceIdx + 1)).map((s) => s.toLowerCase());

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
const rpc = createRpc(cfg.rpcUrl);
const log = (s: string) => console.log(`${new Date().toISOString()} ${s}`);

const lsts = COMPANIES.flatMap((c) => c.lsts).filter((l) => l.managerFeeAccount && (wanted.length === 0 || wanted.includes(l.symbol.toLowerCase())));
for (const l of lsts) {
  const r = await backfillLst({ rpc, db, mint: l.mint, decimals: l.decimals, feeAccount: l.managerFeeAccount!, sinceMs, log, batchSize: Number(process.env.BACKFILL_BATCH) || 10, pauseMs: Number(process.env.BACKFILL_PAUSE_MS) || 1200 });
  log(`${l.symbol}: listed ${r.listed}, fetched ${r.fetched}, supply changes ${r.changes}, anchor ${r.anchor.supplyRaw} @ slot ${r.anchor.slot}`);
  const anchor = db.supplyAnchor(l.mint);
  if (!anchor) continue;
  const pts = reconstructSeries(db.supplyChanges(l.mint), anchor, l.decimals);
  const daily = dailyCloses(pts, isoDay(sinceMs), isoDay(Date.now()));
  const weekly = daily.filter((_, i) => i % 7 === 0 || i === daily.length - 1);
  for (const d of weekly) log(`${l.symbol} ${d.day} ${Math.round(d.supply).toLocaleString("en-US")}`);
  for (const m of bigMoves(pts, 0.05, 100_000)) log(`${l.symbol} move ${m.at} ${m.delta > 0 ? "+" : ""}${Math.round(m.delta).toLocaleString("en-US")} -> ${Math.round(m.supply).toLocaleString("en-US")} ${m.signature}`);
}
db.close();
