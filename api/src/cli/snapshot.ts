/** One chain snapshot plus (optionally) a CoinGecko pull: `pnpm snapshot [--cg]`. */
import { createCg } from "../cg/client.ts";
import { createRpc } from "../chain/rpc.ts";
import { COMPANIES } from "../companies.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { createRecorder } from "../recorder.ts";

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
const log = (s: string) => console.log(`${new Date().toISOString()} ${s}`);
const recorder = createRecorder({ rpc: createRpc(cfg.rpcUrl), cg: createCg(cfg.cg), db, companies: COMPANIES, log });
const r = await recorder.chainSnapshot();
log(`${r.snapshots} snapshots, ${r.events.length} new events`);
if (process.argv.includes("--cg")) await recorder.cgPull();
db.close();
