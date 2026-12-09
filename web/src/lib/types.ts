// Shapes of the Stocktake API (api/src/http.ts and service.ts). Only the fields the site reads.

export type Confidence = "published" | "branded" | "third_party" | "inferred";

export interface Receipt {
  id: string;
  endpoint: string;
  url: string;
  fetchedAt: string;
  bodySha256: string;
}

export interface Source {
  label: string;
  url: string;
  asOf?: string;
}

export interface FilingDeadline {
  form: string;
  periodEnd: string;
  deadline: string;
  daysUntil: number;
}

export interface SolPrice {
  usd: number;
  at: string;
  receipt: Receipt;
}

export interface Commitment {
  [k: string]: unknown;
}

export interface Health {
  ok: boolean;
  now: string;
  lastChainSnapshot: string | null;
  lastCgPull: string | null;
  lastPricePull: string | null;
  solPrice: SolPrice | null;
  lstHistory: Array<{ symbol: string; rows: number; anchorUpdatedAt: string | null }>;
  commitments: Commitment[];
}

export interface CompanyRow {
  id: string;
  name: string;
  ticker: string;
  coverage: "watched" | "reported_only";
  reportedSol: number | null;
  reportedAsOf: string | null;
  reportedFrom: "filing" | "coingecko" | null;
  coingeckoSol: number | null;
  verifiableSol: number | null;
  verifiablePct: number | null;
  upperBoundPct: number | null;
  observedAt: string | null;
  nextFiling: FilingDeadline | null;
  lastEvent: { at: string; kind: string; sentence: string } | null;
}

export interface CompaniesResponse {
  companies: CompanyRow[];
  solPrice: SolPrice | null;
}

export interface EventAccount {
  address: string;
  role: string;
  url: string;
  confidence: Confidence | null;
}

export interface StEvent {
  id: string;
  kind: "stake_deactivation" | "new_stake_account" | "lst_supply_change" | "kamino_near_liquidation";
  companyId: string;
  at: string;
  epoch: number | null;
  sentence: string;
  amounts: Record<string, number | null>;
  accounts: EventAccount[];
  confidence: Confidence;
  confidenceLabel: string;
  nextFiling: FilingDeadline | null;
  sources: Source[];
}

export interface LadderLeg {
  companyId: string;
  group: string;
  label: string;
  kind: string;
  level: "soft" | "hard";
  triggerPriceUsd: number;
  sol: number;
  basis: "computed_from_filing" | "live_onchain";
  confidence: Confidence;
  source: Source;
  computation: string;
  assumptions: string[];
  assumptionBased: boolean;
}

export interface LadderRow {
  priceUsd: number;
  hardSol: number;
  softSol: number;
  totalSol: number;
  totalExcludingInferredSol: number;
  byCompany: Record<string, { hardSol: number; softSol: number; totalSol: number }>;
}

export interface Undisclosed {
  companyId: string;
  loanId: string;
  lender: string;
  principalUsd: number | null;
  reason: string;
  otherTriggers: string[];
  notes: string[];
  source: Source;
}

export interface LadderResponse {
  solPrice: SolPrice | null;
  method: string;
  at: (LadderRow & { triggered: LadderLeg[] }) | null;
  grid: LadderRow[];
  legs: LadderLeg[];
  undisclosed: Undisclosed[];
}

export interface Correction {
  companyId: string;
  kind: "holdings_vs_filing" | "holdings_vs_chain";
  coingecko: { sol: number; asOf: string | null; sourceUrl: string | null; receiptId: string | null };
  other: { sol: number; asOf: string | null; label: string; url: string | null };
  diffPct: number;
  sentence: string;
}

export interface CorrectionsResponse {
  threshold: number;
  corrections: Correction[];
  dataQuality: Array<{ companyId: string; notes: string[] }>;
}

export interface ObservedItem {
  kind: "lst_pool" | "stake" | "kamino_collateral";
  label: string;
  account: string;
  url: string;
  sol: number;
  confidence: Confidence;
  confidenceLabel: string;
  countsTowardTreasury: boolean;
  note?: string;
}

export interface Disclosure {
  sol: number;
  asOf: string;
  source: Source;
  note?: string;
}

export interface Reconciliation {
  companyId: string;
  name: string;
  ticker: string;
  coverage: "watched" | "reported_only";
  reported: {
    coingecko: { sol: number; asOf: string | null; sourceUrl: string | null; receipt: Receipt | null } | null;
    filing: Disclosure | null;
    latest: { sol: number; asOf: string | null; from: "coingecko" | "filing"; sourceUrl: string | null } | null;
  };
  observed: {
    at: string | null;
    epoch: number | null;
    items: ObservedItem[];
    byConfidence: Record<Confidence, number>;
    verifiableSol: number;
    upperBoundSol: number;
  };
  verifiablePct: number | null;
  upperBoundPct: number | null;
  deltaSinceDisclosure: { disclosureDate: string; observedThen: number; observedNow: number; delta: number; basis: string } | null;
  context: Array<{ validator: string; vote: string; activeSol: number; activatingSol: number; deactivatingSol: number; linkedSol: number; accounts: number }>;
  sentences: string[];
}

export interface StakeAccount {
  address: string;
  withdrawer: string;
  staker: string;
  status: "active" | "activating" | "deactivating" | "inactive";
  sol: number;
  activationEpoch: number | null;
  deactivationEpoch: number | null;
}

export interface LinkedGroup {
  withdrawer: string;
  accounts: number;
  total: number;
  active: number;
  activating: number;
  deactivating: number;
  inactive: number;
  label: string;
  confidence: Confidence;
}

export interface ValidatorSnapshot {
  name: string;
  vote: string;
  confidence: Confidence;
  accounts: number;
  totals: { active: number; activating: number; deactivating: number; inactive: number };
  linked: LinkedGroup[];
  topUnattributed: Array<{ withdrawer: string; accounts: number; total: number; active: number; activating: number; deactivating: number; inactive: number }>;
  stakeAccounts: StakeAccount[];
}

export interface LstSnapshot {
  symbol: string;
  mint: string;
  confidence: Confidence;
  treasuryShare: "whole" | "unknown_share";
  supply: number;
  pool: { address: string; totalSol: number; poolTokenSupply: number; rate: number; lastUpdateEpoch: number } | null;
}

export interface KaminoSnapshot {
  address: string;
  owner: string;
  confidence: Confidence;
  collateralSol: number;
  debtValueUsd: number;
  ltv: number;
  liquidationLtv: number;
  liquidationPriceUsd: number | null;
  solPriceUsd: number;
  healthRatio: number;
  [k: string]: unknown;
}

export interface CompanySnapshot {
  companyId: string;
  at: string;
  epoch: number;
  slot: number;
  validators: ValidatorSnapshot[];
  lsts: LstSnapshot[];
  kamino: KaminoSnapshot[];
  errors: string[];
}

export interface LstTimeline {
  symbol: string;
  mint: string;
  confidence: Confidence;
  treasuryShare: "whole" | "unknown_share";
  historyNote: string | null;
  source: string;
  anchor: { supply: number; slot: number; updatedAt: string } | null;
  changes: number;
  daily: Array<{ day: string; supply: number }>;
  bigMoves: Array<{ at: string; slot: number; signature: string; delta: number; supply: number; url: string }>;
}

export interface SeriesPoint {
  at: string;
  value: number;
}

export interface Loan {
  id: string;
  lender: string;
  description: string;
  principalUsd: number | null;
  asOf: string;
  collateralSol: number | null;
  collateralBasis: "disclosed" | "computed" | null;
  collateralComputation?: string;
  triggers: Array<{ kind: string; level: "soft" | "hard"; collateralRatio: number; threshold: string }>;
  otherTriggers: string[];
  source: Source;
  extraSources?: Source[];
  quote: string | null;
  notes: string[];
}

export interface CompanyDetail {
  company: {
    id: string;
    name: string;
    ticker: string;
    exchange: string;
    cik: string | null;
    cgEntityId: string;
    coverage: "watched" | "reported_only";
    notes: string[];
  };
  reconciliation: Reconciliation;
  corrections: Correction[];
  coingecko: {
    entity: { sol: number; [k: string]: unknown } | null;
    transactions: Array<{ at: string; balanceAfter: number; sourceUrl: string | null; [k: string]: unknown }>;
    holdingChart: unknown[];
    dataQuality: string[];
    receipts: Receipt[];
    tokenizedShares: Array<{ symbol: string; issuer: string; mint: string; cgCoinId: string | null; price: { priceUsd?: number; [k: string]: unknown } | null; receipt: Receipt | null }>;
  };
  onchain: CompanySnapshot | null;
  timeline: {
    lst: LstTimeline[];
    validators: Array<{ vote: string; name: string; active: SeriesPoint[]; activating: SeriesPoint[]; deactivating: SeriesPoint[] }>;
    kamino: Array<{ address: string; ltv: SeriesPoint[]; liquidationPriceUsd: SeriesPoint[] }>;
    disclosures: Array<{ at: string; sol: number; source: Source; from: "filing" | "coingecko" }>;
  };
  events: StEvent[];
  ladder: { legs: LadderLeg[]; undisclosed: Undisclosed[] };
  nextFiling: FilingDeadline | null;
  sources: {
    validators: Array<{ name: string; vote: string; identity: string | null; confidence: Confidence; confidenceLabel: string; source: Source; note?: string }>;
    lsts: Array<{
      symbol: string;
      mint: string;
      pool: string | null;
      withdrawAuthority: string | null;
      confidence: Confidence;
      confidenceLabel: string;
      treasuryShare: "whole" | "unknown_share";
      source: Source;
      note?: string;
      historyNote?: string;
    }>;
    withdrawAuthorities: Array<{ address: string; label: string; confidence: Confidence; confidenceLabel: string; source: Source; note?: string }>;
    kamino: Array<{ address: string; market: string; owner: string; confidence: Confidence; confidenceLabel: string; source: Source; note?: string }>;
    loans: Loan[];
    filingCalendar: { fiscalYearEnd: string; quarterlyForm: string; annualForm: string; filerCategory: string | null; source: Source } | null;
    latestDisclosure: Disclosure | null;
  };
}
