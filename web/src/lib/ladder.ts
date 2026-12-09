// The API's ladder rule (api/src/ladder.ts, ladderRow), so any price can be read without a request:
// per collateral group the whole collateral counts once, as hard when a liquidation or LTV-cap
// trigger is at or above the price, else as soft when a margin-call trigger is.

import type { LadderLeg } from "./types";

export interface Pool {
  group: string;
  companyId: string;
  name: string;
  sol: number;
  legs: LadderLeg[];
  /** Any leg rests on an inferred link or inferred inputs. */
  inferred: boolean;
  /** Any leg rests on an assumption the API spells out. */
  assumed: boolean;
}

export function pools(legs: LadderLeg[]): Pool[] {
  const by = new Map<string, LadderLeg[]>();
  for (const l of legs) by.set(l.group, [...(by.get(l.group) ?? []), l]);
  return [...by.entries()]
    .map(([group, ls]) => {
      const sorted = [...ls].sort((a, b) => b.triggerPriceUsd - a.triggerPriceUsd);
      return {
        group,
        companyId: sorted[0].companyId,
        name: sorted[0].label.split(":")[0],
        sol: Math.max(...sorted.map((l) => l.sol)),
        legs: sorted,
        inferred: sorted.some((l) => l.confidence === "inferred"),
        assumed: sorted.some((l) => l.assumptionBased),
      };
    })
    .sort((a, b) => b.legs[0].triggerPriceUsd - a.legs[0].triggerPriceUsd);
}

export type PoolState = "held" | "soft" | "hard";

export function poolState(p: Pool, price: number): PoolState {
  const crossed = p.legs.filter((l) => price <= l.triggerPriceUsd);
  if (crossed.length === 0) return "held";
  return crossed.some((l) => l.level === "hard") ? "hard" : "soft";
}

export function totalsAt(ps: Pool[], price: number) {
  let hard = 0, soft = 0, exInferred = 0;
  for (const p of ps) {
    const s = poolState(p, price);
    if (s === "held") continue;
    if (s === "hard") hard += p.sol;
    else soft += p.sol;
    if (!p.inferred) exInferred += p.sol;
  }
  return { hard, soft, total: hard + soft, exInferred };
}

/** The highest trigger at or above the price: the one that last bit as the price fell. */
export function lastCrossed(ps: Pool[], price: number): { pool: Pool; leg: LadderLeg } | null {
  let best: { pool: Pool; leg: LadderLeg } | null = null;
  for (const pool of ps) for (const leg of pool.legs) if (price <= leg.triggerPriceUsd && (!best || leg.triggerPriceUsd < best.leg.triggerPriceUsd)) best = { pool, leg };
  return best;
}

export const KIND_WORD: Record<string, string> = {
  margin_call: "margin call",
  urgent_margin_call: "urgent margin call",
  ltv_cap: "LTV cap",
  liquidation: "liquidation",
};
