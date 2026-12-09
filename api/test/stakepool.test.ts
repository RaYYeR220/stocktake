import { describe, expect, it } from "vitest";
import { decodeStakePool, decodeValidatorList, poolWithdrawAuthority } from "../src/chain/stakepool.ts";
import { COMPANIES } from "../src/companies.ts";
import { b64, fixture, fwdPool } from "./helpers.ts";

const pool = (name: string) => {
  const v = fixture(`rpc/pool_${name}.json`).result.value;
  return { owner: v.owner as string, state: decodeStakePool(b64(v.data[0])) };
};

describe("SPL stake-pool layout (checked against live accounts)", () => {
  it("decodes fwdSOL's Sanctum pool", () => {
    const { owner, state } = pool("fwdsol");
    expect(owner).toBe("SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY");
    expect(state.poolMint).toBe("cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm");
    expect(state.validatorList).toBe("Gfj8Zfvwfb7Jw38GLBHHkCUpgonB477gPKK75KvRt4s4");
    expect(state.reserveStake).toBe("FDjBN7LDysGEDvyy4hgh8sSP9ugVyGAS7spoYBkUnbTb");
    expect(state.totalLamports).toBe(2891130438288077n);
    expect(state.poolTokenSupply).toBe(2722613860929761n);
    expect(state.lastUpdateEpoch).toBe(1109n);
  });

  it("decodes dfdvSOL and STKESOL with the fields the recon lists", () => {
    const d = pool("dfdvsol").state;
    expect(d.poolMint).toBe("sctmB7GPi5L2Q5G9tUSzXvhZ4YiDMEGcRov9KfArQpx");
    expect(d.manager).toBe("8JS6XsMPo2u3EyeeY3p2jvzHEhdUtCKgarHpJ3PAonyv");
    expect(d.reserveStake).toBe("CqVtn1fw7LJQ2u8oNd2KktYy19tZmQFjnNb1pCgKb7bX");
    const s = pool("stkesol");
    expect(s.owner).toBe("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
    expect(s.state.poolMint).toBe("stke7uu3fXHsGqKVVjKnkmj65LRPVrqr4bLG2SJg7rh");
  });

  it("matches the registry's pool accounts", () => {
    for (const name of ["fwdsol", "dfdvsol", "stkesol"]) {
      const st = pool(name).state;
      const lst = COMPANIES.flatMap((c) => c.lsts).find((l) => l.mint === st.poolMint)!;
      expect(lst.validatorList).toBe(st.validatorList);
      expect(lst.reserve).toBe(st.reserveStake);
      expect(lst.managerFeeAccount).toBe(st.managerFeeAccount);
    }
  });

  it("rejects other account types", () => {
    expect(() => decodeStakePool(new Uint8Array(611))).toThrow(/not a stake pool/);
    expect(() => decodeStakePool(new Uint8Array(10))).toThrow(/too short/);
  });

  it("decodes validator lists", () => {
    const d = decodeValidatorList(b64(fixture("rpc/vlist_dfdvsol.json").result.value.data[0]));
    expect(d.maxValidators).toBe(10);
    expect(d.validators).toHaveLength(1);
    expect(d.validators[0]!.voteAccount).toBe("2iWXwF2Q5W6o7yntV2mkbxncB4rYHnX61y3NU8a8EFMJ");
    expect(d.validators[0]!.activeStakeLamports).toBe(2179648096367868n);
  });

  it("computes pool SOL, rate and transient stake", () => {
    const v = fwdPool();
    expect(v.totalSol).toBeCloseTo(2_891_130.44, 2);
    expect(v.rate).toBeCloseTo(1.0619, 4);
    expect(v.validators[0]!.vote).toBe("3JD3jMmnR6g88qff2WZ3cMHJRjJMUk9yVZtmYTYeFrXf");
    expect(v.validators[0]!.transientSol).toBeCloseTo(1_911_419.9, 1);
  });
});

describe("pool withdraw authority", () => {
  it("derives the registry's authorities from [pool, 'withdraw']", async () => {
    for (const l of COMPANIES.flatMap((c) => c.lsts)) {
      expect(await poolWithdrawAuthority(l.poolProgram!, l.pool!)).toBe(l.withdrawAuthority);
    }
  });

  it("is fwdSOL's mint authority", () => {
    expect(fixture("rpc/mint_fwdsol.json").result.value.data.parsed.info.mintAuthority).toBe("3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA");
  });
});
