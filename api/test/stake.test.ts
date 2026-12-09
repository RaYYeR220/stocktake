import { describe, expect, it } from "vitest";
import { groupStake, parseStakeAccounts, stakeSol, stakeStatus, type StakeAccount } from "../src/chain/stake.ts";
import { U64_MAX } from "../src/util.ts";
import { FIXTURE_EPOCH, fixture } from "./helpers.ts";

const FWD_VOTE = "3JD3jMmnR6g88qff2WZ3cMHJRjJMUk9yVZtmYTYeFrXf";
const raw = fixture("rpc/stake_forward.json").result as unknown[];

describe("stakeStatus", () => {
  const acc = (activation: bigint, deactivation: bigint) => ({ activationEpoch: activation, deactivationEpoch: deactivation });
  it("activates in the activation epoch and is active after it", () => {
    expect(stakeStatus(acc(1109n, U64_MAX), 1109)).toBe("activating");
    expect(stakeStatus(acc(1108n, U64_MAX), 1109)).toBe("active");
  });
  it("deactivates in the deactivation epoch and is inactive after it", () => {
    expect(stakeStatus(acc(900n, 1109n), 1109)).toBe("deactivating");
    expect(stakeStatus(acc(900n, 1108n), 1109)).toBe("inactive");
  });
  it("treats a delegation deactivated in its own activation epoch as inactive", () => {
    expect(stakeStatus(acc(1109n, 1109n), 1109)).toBe("inactive");
  });
});

describe("stakeSol", () => {
  const a: StakeAccount = {
    address: "x", lamports: 5_002_282_880, staker: "s", withdrawer: "w", voter: "v",
    delegatedLamports: 4_000_000_000, activationEpoch: 1n, deactivationEpoch: U64_MAX, rentExemptReserve: 2_282_880,
  };
  it("uses the delegation while staked and the withdrawable balance once inactive", () => {
    expect(stakeSol(a, "active")).toBe(4);
    expect(stakeSol(a, "inactive")).toBeCloseTo(5, 9);
  });
});

describe("Forward validator stake (real getProgramAccounts response, epoch 1109)", () => {
  const accounts = parseStakeAccounts(raw);
  const g = groupStake(FWD_VOTE, accounts, FIXTURE_EPOCH);

  it("parses every delegated account", () => {
    expect(raw).toHaveLength(428);
    expect(accounts).toHaveLength(428);
    expect(accounts.every((a) => a.voter === FWD_VOTE)).toBe(true);
  });

  it("splits SOL by status for the current epoch", () => {
    expect(g.totals.active).toBeCloseTo(2_699_356.66, 1);
    expect(g.totals.activating).toBeCloseTo(1_911_420.9, 1);
    expect(g.totals.deactivating).toBe(0);
    expect(g.totals.inactive).toBeLessThan(10_000);
  });

  it("groups by withdraw authority, largest first", () => {
    const pool = g.byWithdrawer[0]!;
    expect(pool.withdrawer).toBe("3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA");
    expect(pool.active).toBeCloseTo(979_710.43, 1);
    expect(pool.activating).toBeCloseTo(1_911_419.9, 1);
    const anf = g.byWithdrawer.find((x) => x.withdrawer === "ANFko3U2ZseojGwtsuxXtL1qz6Cy3ELeVSjofeqESRps")!;
    expect(anf.active).toBeCloseTo(1_252_197.98, 1);
    const sum = g.byWithdrawer.reduce((s, x) => s + x.total, 0);
    expect(sum).toBeCloseTo(g.totals.active + g.totals.activating + g.totals.deactivating + g.totals.inactive, 3);
  });

  it("drops undelegated or malformed accounts", () => {
    expect(parseStakeAccounts([{ pubkey: "x" }, { pubkey: "y", account: { lamports: 1, data: { parsed: { type: "initialized", info: { meta: { rentExemptReserve: "1", authorized: { staker: "a", withdrawer: "b" } } } } } } }])).toEqual([]);
  });
});
