import type { Metadata } from "next";
import Link from "next/link";
import { DataByCg } from "@/components/Cg";
import { AreaSquare, ConfSwatch } from "@/components/marks";
import { API_URL, getCompany, getHealth, getLadder } from "@/lib/api";
import { utc } from "@/lib/format";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Methodology",
  description: "How Stocktake reads filings, the CoinGecko public treasury API and Solana, what each confidence level means, and what it cannot check.",
};

const CG_ENDPOINTS: Array<[string, string]> = [
  ["/entities/list", "the list of public companies CoinGecko tracks"],
  ["/companies/public_treasury/{coin_id}", "every company holding SOL, with CoinGecko's figure"],
  ["/public_treasury/{entity_id}", "one company's holdings, mNAV and 7/30/90-day changes"],
  ["/public_treasury/{entity_id}/transaction_history", "dated buys and sells with their sources; the latest one is CoinGecko's as-of date"],
  ["/public_treasury/{entity_id}/{coin_id}/holding_chart", "the holding series, checked for gaps and zero values"],
  ["/simple/price", "the live SOL price for the ladder"],
  ["/coins/{id}/history", "SOL on a past date, for collateral that a filing states only in dollars"],
  ["/onchain/networks/solana/tokens/{address}", "prices of tokenized company shares on Solana"],
];

const RPC_READS: Array<[string, string]> = [
  ["getProgramAccounts (Stake program, filtered by vote account)", "every stake account delegated to each company validator, grouped by withdraw authority"],
  ["getAccountInfo, getMultipleAccounts", "stake pool state and validator lists; Kamino obligations and reserves"],
  ["getTokenSupply", "the supply of each company-branded liquid staking token"],
  ["getSignaturesForAddress, getTransaction", "mint and burn history through each pool's manager fee account, rebuilt into a supply series"],
  ["getEpochInfo", "the epoch and slot each snapshot belongs to"],
  ["getBalance, sendTransaction", "posting the daily SPL memo commitment"],
];

export default async function MethodologyPage() {
  const [health, ladder, fwd] = await Promise.all([getHealth(), getLadder(), getCompany("forward")]);
  const h = health.data;
  const historyNote = fwd?.data.timeline.lst.find((l) => l.historyNote)?.historyNote ?? null;
  const assumptions = [...new Set(ladder.data.legs.flatMap((l) => l.assumptions))];
  const inferredKamino = ladder.data.legs.find((l) => l.basis === "live_onchain" && l.confidence === "inferred");

  return (
    <main id="main" className="page">
      <div className="wrap">
        <header className="phead">
          <h1 className="enter">How it&rsquo;s checked.</h1>
          <p className="lede">
            Stocktake reads what a company reported and what the Solana chain shows at accounts the company published or branded, every hour, and keeps the receipts. It never fills a gap with an estimate: a figure nobody published is shown as not published.
          </p>
        </header>

        <div className="prose">
          <h2>Four confidence levels</h2>
          <p>Every account, figure and trigger carries one level. The mark goes with a word, so colour never carries the meaning alone.</p>
          <div className="legend" style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <ConfSwatch level="published" size={14} />
              <b>Published by the company</b>An address or figure the company itself disclosed. Counts as verifiable.
            </div>
            <div>
              <ConfSwatch level="branded" size={14} />
              <b>Company-branded</b>Its named validator, liquid staking token or stake pool, checked on chain (for example, a pool&rsquo;s withdraw authority derived from the pool). Counts as verifiable only when the company reported the pool as wholly its own.
            </div>
            <div>
              <ConfSwatch level="third_party" size={14} />
              <b>Third-party label</b>A tracker or explorer tag. Upper bound only.
            </div>
            <div>
              <ConfSwatch level="inferred" size={14} />
              <b>Inferred by Stocktake</b>From size, timing or the validator it chose, with the reasoning printed beside it. Upper bound only, never verifiable.
            </div>
            <div>
              <AreaSquare size={14} reported={1} verified={0} upper={0} reportedOnly />
              <b>Reported only</b>The company has published no onchain account, so only its filings and CoinGecko can be read.
            </div>
          </div>

          <h3>Verifiable and upper bound</h3>
          <p>
            <b>Verifiable</b> is SOL at published or company-branded accounts that hold treasury only. A branded pool that outside holders can also use does not count, because the company&rsquo;s share of it is not published.
          </p>
          <p>
            <b>Upper bound</b> adds everything tied to the company at any confidence: inferred accounts, third-party labels and open pools at full size. It can exceed what the company reported.
          </p>
          <p>
            <b>Reported</b> is the latest filing, or CoinGecko&rsquo;s figure when no filing is as new. Both are always shown when they differ; see <Link href="/corrections">corrections</Link>.
          </p>

          <h2>The wording rule</h2>
          <p>
            Every movement sentence has an account as its subject: &ldquo;SOL left company-branded pool fwdSOL&rdquo;, never &ldquo;the company sold&rdquo;. The ladder speaks of SOL that becomes sellable, never of a forced sale. The wallet that redeems or deposits is &ldquo;a wallet&rdquo; unless a public source ties it to the company. When the company has spoken about a move, its statement sits next to it.
          </p>

          <h2>What is flagged</h2>
          <ul>
            <li>A company-branded pool&rsquo;s token supply moving 5% or more within 24 hours.</li>
            <li>50,000 SOL or more starting to deactivate from a withdraw authority tied to the company.</li>
            <li>A new stake account of 100,000 SOL or more on a company validator, with its withdraw authority attributed or marked as not attributed.</li>
            <li>A Kamino obligation reaching 95% of its liquidation LTV.</li>
          </ul>
          <p>Each event carries the days left to the company&rsquo;s next mandatory filing, computed from its fiscal year end and filer category.</p>

          <h2>The ladder</h2>
          <p>{ladder.data.method}</p>
          <p>
            Legs that rest on an assumption print it in full. Today that includes: {assumptions.map((a, i) => <span key={a}>{i ? " " : ""}&ldquo;{a}&rdquo;</span>)}
            {inferredKamino ? ` The Kamino obligation ${inferredKamino.label.split(":")[0].replace("Kamino obligation ", "")} is attributed by inference, so its leg is marked inferred and can be excluded.` : ""}
          </p>

          <h2>Data sources</h2>
          <h3>
            CoinGecko API (<DataByCg label="Data by CoinGecko API" />)
          </h3>
          <div className="ep">
            {CG_ENDPOINTS.map(([e, w]) => (
              <div key={e}>
                <code>{e}</code>
                <span>{w}</span>
              </div>
            ))}
          </div>
          <p>Each response is stored with its endpoint, URL, fetch time and the SHA-256 of the body. Company pages link every CoinGecko figure to that receipt.</p>
          <h3>Solana mainnet RPC reads</h3>
          <div className="ep">
            {RPC_READS.map(([e, w]) => (
              <div key={e}>
                <code>{e}</code>
                <span>{w}</span>
              </div>
            ))}
          </div>
          <h3>Filings</h3>
          <p>8-K, 10-Q, 10-K, 6-K and company releases, each linked where it is used, with the date it speaks for.</p>

          <h2>Refresh cadence</h2>
          <ul>
            <li>Chain snapshot of every watched company: hourly. Latest: {h.lastChainSnapshot ? utc(h.lastChainSnapshot) : "none yet"}.</li>
            <li>SOL price and tokenized share prices: hourly. Latest: {h.lastPricePull ? utc(h.lastPricePull) : "none yet"}.</li>
            <li>CoinGecko public treasury data: daily. Latest: {h.lastCgPull ? utc(h.lastCgPull) : "none yet"}.</li>
            <li>This site: pages regenerate every 60 seconds from the API; the freshness line polls the API every minute.</li>
            <li>
              Daily commitment: the previous UTC day&rsquo;s snapshots are hashed and posted as an SPL memo, <code>stocktake:v1:day:&lt;date&gt;:sha256:&lt;hash&gt;</code>.{" "}
              {h.commitments.length ? `The API lists ${h.commitments.length} recent commitments.` : "None has been posted yet."}
            </li>
          </ul>

          <h2>Known limits</h2>
          <ul>
            {historyNote ? <li>fwdSOL supply history: {historyNote}</li> : null}
            <li>Historical pool supply is valued at today&rsquo;s pool rate.</li>
            <li>Custodied SOL (Coinbase, Anchorage, BitGo and others) cannot be seen on chain unless the company publishes the addresses. Most companies do not.</li>
            <li>A company validator is not a treasury: most stake delegated to it can belong to anyone. Only stake under a tied withdraw authority is counted.</li>
            <li>Loans whose collateral or trigger levels are not disclosed are listed as &ldquo;not on the ladder&rdquo;, never estimated.</li>
            <li>CoinGecko figures can lag filings by months; each company page prints the age of CoinGecko&rsquo;s latest entry.</li>
          </ul>

          <h2 id="api">API</h2>
          <p>Everything on this site comes from a public JSON API.</p>
          <div className="ep">
            {[
              ["/v1/health", "freshness, SOL price, history coverage, commitments"],
              ["/v1/companies", "every company with reported, CoinGecko and verifiable SOL"],
              ["/v1/company/:id", "one company: reconciliation, accounts, timeline, events, ladder legs, sources"],
              ["/v1/ladder?price=", "legs, the $20–$200 grid and the total at any price"],
              ["/v1/events", "flagged moves, newest first"],
              ["/v1/events.rss", "the same as RSS"],
              ["/v1/corrections", "CoinGecko against newer filings, plus data notes"],
            ].map(([e, w]) => (
              <div key={e}>
                <code>
                  <a href={`${API_URL}${e.replace(":id", "forward").replace("price=", "price=50")}`}>{e}</a>
                </code>
                <span>{w}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
