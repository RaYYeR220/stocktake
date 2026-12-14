// Saves every API payload the site reads into src/snapshot/data.json.
// The site falls back to this file, with its own timestamp, when the live API does not answer.
// If any request fails, the existing snapshot is kept as it is.
import { writeFile } from "node:fs/promises";

const API = (process.env.NEXT_PUBLIC_API_URL || "https://stocktake.34-179-213-203.sslip.io").replace(/\/$/, "");
const OUT = new URL("../src/snapshot/data.json", import.meta.url);

async function get(path) {
  const res = await fetch(API + path, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

try {
  const [health, companies, ladder, events, corrections] = await Promise.all([
    get("/v1/health"),
    get("/v1/companies"),
    get("/v1/ladder"),
    get("/v1/events?limit=200"),
    get("/v1/corrections"),
  ]);
  const company = {};
  for (const c of companies.companies) company[c.id] = await get(`/v1/company/${c.id}`);
  const data = { fetchedAt: new Date().toISOString(), api: API, health, companies, ladder, events, corrections, company };
  await writeFile(OUT, JSON.stringify(data));
  console.log(`snapshot: ${Object.keys(company).length} companies, ${events.events.length} events, chain read ${health.lastChainSnapshot}`);
} catch (e) {
  console.warn(`snapshot: kept the previous file (${e.message})`);
}
