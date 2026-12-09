import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodeObligation, decodeReserve, obligationHealth, type Reserve } from "../src/chain/kamino.ts";
import { decodeStakePool, decodeValidatorList, poolView } from "../src/chain/stakepool.ts";
import { companyById, type Company } from "../src/companies.ts";
import { validatorSnapshot, type CompanySnapshot } from "../src/snapshot.ts";

export function fixture<T = any>(path: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)), "utf8")) as T;
}

export const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

export function company(id: string): Company {
  const c = companyById(id);
  if (!c) throw new Error(`no company ${id}`);
  return c;
}

/** Epoch the stake fixture was captured in. */
export const FIXTURE_EPOCH = fixture("rpc/epoch.json").result.epoch as number;

export function fwdPool() {
  const p = fixture("rpc/pool_fwdsol.json").result.value;
  const vl = fixture("rpc/vlist_fwdsol.json").result.value;
  return poolView("2iZHumJq19hyCYkD3xFoZ6dbiFbJ5nqbwALMdJBYQsJa", p.owner, decodeStakePool(b64(p.data[0])), 9, decodeValidatorList(b64(vl.data[0])).validators);
}

export function kaminoHealth() {
  const ob = decodeObligation(b64(fixture("kamino/obligation.json").result.value.data[0]));
  const keys = ["d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q", "2gc9Dm1eB6UgVYFBUN9bWks6Kes9PbWSaPaa9DqyvEiN"];
  const accs = fixture("kamino/reserves.json").result.value as Array<{ data: [string, string] }>;
  const reserves = new Map<string, Reserve>(keys.map((k, i) => [k, decodeReserve(k, b64(accs[i]!.data[0]))]));
  return { ob, reserves, health: obligationHealth("2qEaRfGQW11DacNqrWtN5s3db7pzag9ZbmBckATZFujh", ob, reserves) };
}

/** Forward as the chain showed it at fixture time. */
export function forwardSnapshot(at = "2026-12-09T00:40:00.000Z"): CompanySnapshot {
  const c = company("forward");
  const mint = fixture("rpc/mint_fwdsol.json").result.value.data.parsed.info;
  const pool = fwdPool();
  return {
    companyId: "forward",
    at,
    epoch: FIXTURE_EPOCH,
    slot: 479192742,
    validators: [validatorSnapshot(c, c.validators[0]!.vote, fixture("rpc/stake_forward.json").result, FIXTURE_EPOCH)],
    lsts: [{ symbol: "fwdSOL", mint: c.lsts[0]!.mint, confidence: "branded", treasuryShare: "whole", supply: Number(mint.supply) / 1e9, supplyRaw: mint.supply, pool }],
    kamino: [],
    errors: [],
  };
}

export function stkeSnapshot(at = "2026-12-09T00:40:00.000Z"): CompanySnapshot {
  return { companyId: "sol-strategies", at, epoch: FIXTURE_EPOCH, slot: 479192742, validators: [], lsts: [], kamino: [{ ...kaminoHealth().health, confidence: "inferred" }], errors: [] };
}
