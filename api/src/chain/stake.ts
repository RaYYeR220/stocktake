import { z } from "zod";
import { lamportsToSol, U64_MAX } from "../util.ts";
import type { Rpc } from "./rpc.ts";

export type StakeStatus = "activating" | "active" | "deactivating" | "inactive";

export interface StakeAccount {
  address: string;
  lamports: number;
  staker: string;
  withdrawer: string;
  voter: string;
  /** Delegated lamports as recorded in the delegation. */
  delegatedLamports: number;
  activationEpoch: bigint;
  deactivationEpoch: bigint;
  rentExemptReserve: number;
}

const parsedStake = z.object({
  pubkey: z.string(),
  account: z.object({
    lamports: z.number(),
    data: z.object({
      parsed: z.object({
        type: z.string(),
        info: z.object({
          meta: z.object({
            rentExemptReserve: z.string(),
            authorized: z.object({ staker: z.string(), withdrawer: z.string() }),
          }),
          stake: z
            .object({
              delegation: z.object({
                voter: z.string(),
                stake: z.string(),
                activationEpoch: z.string(),
                deactivationEpoch: z.string(),
              }),
            })
            .nullable()
            .optional(),
        }),
      }),
    }),
  }),
});

/** Parses a jsonParsed getProgramAccounts result for the Stake program. Undelegated accounts are dropped. */
export function parseStakeAccounts(raw: unknown[]): StakeAccount[] {
  const out: StakeAccount[] = [];
  for (const r of raw) {
    const p = parsedStake.safeParse(r);
    if (!p.success) continue;
    const info = p.data.account.data.parsed.info;
    const d = info.stake?.delegation;
    if (!d) continue;
    out.push({
      address: p.data.pubkey,
      lamports: p.data.account.lamports,
      staker: info.meta.authorized.staker,
      withdrawer: info.meta.authorized.withdrawer,
      voter: d.voter,
      delegatedLamports: Number(d.stake),
      activationEpoch: BigInt(d.activationEpoch),
      deactivationEpoch: BigInt(d.deactivationEpoch),
      rentExemptReserve: Number(info.meta.rentExemptReserve),
    });
  }
  return out;
}

/**
 * Status of a stake account in `epoch`. Warm-up and cool-down rate limits are
 * ignored: a delegation counts as fully active from the epoch after activation.
 */
export function stakeStatus(a: Pick<StakeAccount, "activationEpoch" | "deactivationEpoch">, epoch: number): StakeStatus {
  const e = BigInt(epoch);
  if (a.deactivationEpoch !== U64_MAX) {
    if (a.activationEpoch === a.deactivationEpoch) return "inactive";
    return a.deactivationEpoch >= e ? "deactivating" : "inactive";
  }
  return a.activationEpoch >= e ? "activating" : "active";
}

/**
 * SOL an account represents in a given status: the delegation for staked
 * accounts, and the withdrawable balance (lamports above rent) once inactive.
 */
export function stakeSol(a: StakeAccount, status: StakeStatus): number {
  if (status === "inactive") return lamportsToSol(Math.max(0, a.lamports - a.rentExemptReserve));
  return lamportsToSol(a.delegatedLamports);
}

export interface StakeBuckets {
  active: number;
  activating: number;
  deactivating: number;
  inactive: number;
}

export interface WithdrawerGroup extends StakeBuckets {
  withdrawer: string;
  accounts: number;
  total: number;
}

export interface StakeAccountView {
  address: string;
  withdrawer: string;
  staker: string;
  status: StakeStatus;
  sol: number;
  activationEpoch: number;
  deactivationEpoch: number | null;
}

export interface VoterStake {
  vote: string;
  epoch: number;
  accounts: number;
  totals: StakeBuckets;
  byWithdrawer: WithdrawerGroup[];
  /** Account-level view, largest first. */
  stakeAccounts: StakeAccountView[];
}

const emptyBuckets = (): StakeBuckets => ({ active: 0, activating: 0, deactivating: 0, inactive: 0 });

export function viewAccount(a: StakeAccount, epoch: number): StakeAccountView {
  const status = stakeStatus(a, epoch);
  return {
    address: a.address,
    withdrawer: a.withdrawer,
    staker: a.staker,
    status,
    sol: stakeSol(a, status),
    activationEpoch: Number(a.activationEpoch),
    deactivationEpoch: a.deactivationEpoch === U64_MAX ? null : Number(a.deactivationEpoch),
  };
}

/** Groups stake accounts by withdraw authority with per-status SOL for `epoch`. */
export function groupStake(vote: string, accounts: StakeAccount[], epoch: number): VoterStake {
  const totals = emptyBuckets();
  const groups = new Map<string, WithdrawerGroup>();
  const views = accounts.map((a) => viewAccount(a, epoch));
  for (const v of views) {
    totals[v.status] += v.sol;
    let g = groups.get(v.withdrawer);
    if (!g) {
      g = { withdrawer: v.withdrawer, accounts: 0, total: 0, ...emptyBuckets() };
      groups.set(v.withdrawer, g);
    }
    g.accounts += 1;
    g[v.status] += v.sol;
    g.total += v.sol;
  }
  return {
    vote,
    epoch,
    accounts: accounts.length,
    totals,
    byWithdrawer: [...groups.values()].sort((a, b) => b.total - a.total),
    stakeAccounts: views.sort((a, b) => b.sol - a.sol),
  };
}

/** Reads every stake account delegated to `vote` and groups it by withdraw authority. */
export async function stakeByVoter(rpc: Rpc, vote: string, epoch: number): Promise<VoterStake> {
  const raw = await rpc.getStakeAccountsByVoter(vote);
  return groupStake(vote, parseStakeAccounts(raw), epoch);
}
