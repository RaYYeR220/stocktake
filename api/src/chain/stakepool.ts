import { address, getAddressEncoder, getProgramDerivedAddress } from "@solana/kit";
import { lamportsToSol, pubkeyAt, rawToUi } from "../util.ts";
import type { Rpc } from "./rpc.ts";

/**
 * SPL stake-pool account layout (shared by the SPL program and Sanctum's fork):
 *   0 account_type u8 (1 = StakePool)
 *   1 manager, 33 staker, 65 stake_deposit_authority (Pubkey)
 *  97 stake_withdraw_bump_seed u8
 *  98 validator_list, 130 reserve_stake, 162 pool_mint, 194 manager_fee_account, 226 token_program_id
 * 258 total_lamports u64, 266 pool_token_supply u64, 274 last_update_epoch u64
 */
export interface StakePoolState {
  manager: string;
  staker: string;
  stakeDepositAuthority: string;
  withdrawBumpSeed: number;
  validatorList: string;
  reserveStake: string;
  poolMint: string;
  managerFeeAccount: string;
  tokenProgram: string;
  totalLamports: bigint;
  poolTokenSupply: bigint;
  lastUpdateEpoch: bigint;
}

export function decodeStakePool(data: Uint8Array): StakePoolState {
  if (data.length < 282) throw new Error(`stake pool account too short: ${data.length} bytes`);
  if (data[0] !== 1) throw new Error(`not a stake pool account (account_type ${data[0]})`);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    manager: pubkeyAt(data, 1),
    staker: pubkeyAt(data, 33),
    stakeDepositAuthority: pubkeyAt(data, 65),
    withdrawBumpSeed: data[97]!,
    validatorList: pubkeyAt(data, 98),
    reserveStake: pubkeyAt(data, 130),
    poolMint: pubkeyAt(data, 162),
    managerFeeAccount: pubkeyAt(data, 194),
    tokenProgram: pubkeyAt(data, 226),
    totalLamports: v.getBigUint64(258, true),
    poolTokenSupply: v.getBigUint64(266, true),
    lastUpdateEpoch: v.getBigUint64(274, true),
  };
}

export type ValidatorStakeStatus = "active" | "deactivating_transient" | "ready_for_removal" | "deactivating_validator" | "deactivating_all";
const STATUS: ValidatorStakeStatus[] = ["active", "deactivating_transient", "ready_for_removal", "deactivating_validator", "deactivating_all"];

export interface ValidatorStakeInfo {
  activeStakeLamports: bigint;
  transientStakeLamports: bigint;
  lastUpdateEpoch: bigint;
  status: ValidatorStakeStatus | "unknown";
  voteAccount: string;
}

/**
 * Validator list layout: account_type u8 (2), max_validators u32, then a
 * borsh Vec (u32 length) of 73-byte entries: active u64, transient u64,
 * last_update_epoch u64, transient_seed u64, unused u32, validator_seed u32,
 * status u8, vote_account Pubkey.
 */
export function decodeValidatorList(data: Uint8Array): { maxValidators: number; validators: ValidatorStakeInfo[] } {
  if (data[0] !== 2) throw new Error(`not a validator list account (account_type ${data[0]})`);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const maxValidators = v.getUint32(1, true);
  const n = v.getUint32(5, true);
  const validators: ValidatorStakeInfo[] = [];
  for (let i = 0; i < n; i++) {
    const o = 9 + i * 73;
    if (o + 73 > data.length) break;
    validators.push({
      activeStakeLamports: v.getBigUint64(o, true),
      transientStakeLamports: v.getBigUint64(o + 8, true),
      lastUpdateEpoch: v.getBigUint64(o + 16, true),
      status: STATUS[data[o + 40]!] ?? "unknown",
      voteAccount: pubkeyAt(data, o + 41),
    });
  }
  return { maxValidators, validators };
}

/** Withdraw authority PDA of a stake pool: seeds [pool, "withdraw"]. It is also the LST's mint authority. */
export async function poolWithdrawAuthority(poolProgram: string, pool: string): Promise<string> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(poolProgram),
    seeds: [getAddressEncoder().encode(address(pool)), "withdraw"],
  });
  return pda;
}

export interface StakePoolView {
  address: string;
  program: string;
  mint: string;
  totalSol: number;
  poolTokenSupply: number;
  /** SOL per pool token. */
  rate: number;
  lastUpdateEpoch: number;
  reserveStake: string;
  manager: string;
  validators: Array<{ vote: string; activeSol: number; transientSol: number; status: string }>;
}

export function poolView(addr: string, program: string, pool: StakePoolState, decimals: number, validators: ValidatorStakeInfo[]): StakePoolView {
  const totalSol = lamportsToSol(pool.totalLamports);
  const supply = rawToUi(pool.poolTokenSupply, decimals);
  return {
    address: addr,
    program,
    mint: pool.poolMint,
    totalSol,
    poolTokenSupply: supply,
    rate: supply > 0 ? totalSol / supply : 0,
    lastUpdateEpoch: Number(pool.lastUpdateEpoch),
    reserveStake: pool.reserveStake,
    manager: pool.manager,
    validators: validators.map((x) => ({
      vote: x.voteAccount,
      activeSol: lamportsToSol(x.activeStakeLamports),
      transientSol: lamportsToSol(x.transientStakeLamports),
      status: x.status,
    })),
  };
}

const fromB64 = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

/** Reads a stake pool and its validator list. */
export async function stakePool(rpc: Rpc, poolAddress: string, decimals = 9): Promise<StakePoolView> {
  const acc = await rpc.getAccountBase64(poolAddress);
  if (!acc) throw new Error(`stake pool ${poolAddress} not found`);
  const pool = decodeStakePool(fromB64(acc.data[0]));
  const list = await rpc.getAccountBase64(pool.validatorList);
  const validators = list ? decodeValidatorList(fromB64(list.data[0])).validators : [];
  return poolView(poolAddress, acc.owner, pool, decimals, validators);
}

export interface LstSupply {
  mint: string;
  raw: string;
  decimals: number;
  supply: number;
}

export async function lstSupply(rpc: Rpc, mint: string): Promise<LstSupply> {
  const s = await rpc.getTokenSupply(mint);
  return { mint, raw: s.amount, decimals: s.decimals, supply: rawToUi(BigInt(s.amount), s.decimals) };
}
