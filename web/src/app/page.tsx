import Link from "next/link";
import Across from "@/components/Across";
import { DataByCg } from "@/components/Cg";
import EventsFeed from "@/components/EventsFeed";
import Hero from "@/components/hero/Hero";
import LadderMini from "@/components/LadderMini";
import { AreaSquare, ConfSwatch } from "@/components/marks";
import { API_URL, combine, getCompanies, getCompany, getCorrections, getEvents, getHealth, getLadder } from "@/lib/api";
import { day, fmt, pct, usd, utc } from "@/lib/format";
import { lastCrossed, pools, totalsAt, KIND_WORD } from "@/lib/ladder";
import { buildReplay, replayableLst } from "@/lib/replay";
import { companyView } from "@/lib/view";

export const revalidate = 60;

export default async function Home() {
  const [health, companies, events, ladder, corrections] = await Promise.all([getHealth(), getCompanies(), getEvents(), getLadder(), getCorrections()]);
  const details = await Promise.all(companies.data.companies.map((c) => getCompany(c.id)));
  const byId = Object.fromEntries(companies.data.companies.map((c, i) => [c.id, details[i]?.data ?? null]));
  const names = Object.fromEntries(companies.data.companies.map((c) => [c.id, c.name]));
  const views = companies.data.companies.map((c) => companyView(c, byId[c.id]));

  // The hero replays the company pool with the most recent move.
  const latestLst = [...events.data.events].filter((e) => e.kind === "lst_supply_change").sort((a, b) => b.at.localeCompare(a.at))[0];
  const heroDetail = latestLst ? byId[latestLst.companyId] : byId["forward"];
  const sym = heroDetail ? replayableLst(heroDetail) : null;
  const model = heroDetail && sym ? buildReplay(heroDetail, sym) : null;

  const origin = combine(health.origin, companies.origin, events.origin, ladder.origin);
  const price = ladder.data.solPrice?.usd ?? null;
  const ps = pools(ladder.data.legs);
  const tot = price != null ? totalsAt(ps, price) : null;
  const crossed = price != null ? lastCrossed(ps, price) : null;
  const commits = health.data.commitments ?? [];

  return (
    <main id="main">
      {model ? (
        <Hero model={model} api={API_URL} health={{ lastChainSnapshot: health.data.lastChainSnapshot, lastCgPull: health.data.lastCgPull }} origin={origin} />
      ) : (
        <header className="hero">
          <div className="chassis">
            <h1>Reported once a quarter. Moving every day.</h1>
            <p className="sub">No pool move is on record yet.</p>
          </div>
        </header>
      )}

      <section className="blk" id="companies" aria-labelledby="companies-h">
        <div className="wrap">
          <p className="eyebrow">Across companies</p>
          <h2 id="companies-h">What they reported, and how much of it the chain can confirm.</h2>
          <p className="lede">
            Reported is the latest filing, or the CoinGecko public treasury entry when no newer filing exists. Verifiable is SOL at accounts the company published or branded that hold treasury only. The upper bound adds inferred accounts and branded pools open to outside holders.
          </p>
          <Across views={views} />
        </div>
      </section>

      <section className="blk" id="moves" aria-labelledby="moves-h">
        <div className="wrap">
          <p className="eyebrow">Latest moves</p>
          <h2 id="moves-h">Every move is a sentence about an account, not a company.</h2>
          <EventsFeed events={events.data.events} names={names} limit={6} />
          <div className="feedlinks">
            <a href={`${API_URL}/v1/events.rss`}>Subscribe to the RSS feed</a>
            <a href={`${API_URL}/v1/events`}>All events as JSON</a>
          </div>
        </div>
      </section>

      <section className="blk" id="ladder" aria-labelledby="ladder-h">
        <div className="wrap">
          <div className="two">
            <div className="panel">
              <p className="eyebrow">The ladder</p>
              <h3 id="ladder-h">Where lenders&rsquo; triggers sit against the live price</h3>
              {price != null && tot ? (
                <>
                  <p className="fig" style={{ marginTop: 16 }}>
                    SOL that could become sellable at <b>{usd(price)}</b> (CoinGecko, {utc(ladder.data.solPrice!.at)})
                  </p>
                  <p className="bigfig">{fmt(tot.total)}</p>
                  <p className="fig" style={{ marginTop: 8 }}>
                    {crossed ? (
                      <>
                        {KIND_WORD[crossed.leg.kind] ?? crossed.leg.kind} at {usd(crossed.leg.triggerPriceUsd)}, {crossed.pool.name}
                        {crossed.pool.inferred ? ", inferred" : ""}: {crossed.leg.level === "hard" ? "a lender may sell" : "the company can still cure"}.
                      </>
                    ) : (
                      "Above every disclosed trigger."
                    )}{" "}
                    Excluding inferred legs: {fmt(tot.exInferred)}.
                  </p>
                  <div style={{ marginTop: 20 }}>
                    <LadderMini ps={ps} price={price} names={names} />
                  </div>
                </>
              ) : (
                <p>The SOL price has not been read yet.</p>
              )}
              <Link className="more" href="/ladder">
                Drag the price on the ladder
              </Link>
            </div>
            <div className="panel" id="corrections">
              <p className="eyebrow">Corrections</p>
              <h3>Where CoinGecko and the latest filing disagree</h3>
              {corrections.data.corrections.map((c) => {
                const v = views.find((x) => x.row.id === c.companyId);
                return (
                  <div className="pair" key={c.companyId + c.kind}>
                    <div className="fig">
                      {names[c.companyId]}
                      <br />
                      <b>
                        CoinGecko lists {pct(Math.abs(c.diffPct))} {c.diffPct > 0 ? "more" : "less"} than the latest {c.kind === "holdings_vs_filing" ? "filing" : "chain read"}
                      </b>
                    </div>
                    <div className="fig">
                      CoinGecko <b>{fmt(c.coingecko.sol)}</b> ({c.coingecko.asOf ? day(c.coingecko.asOf) : "undated"})
                      <br />
                      {c.kind === "holdings_vs_filing" ? "Filing" : "Chain"} <b>{fmt(c.other.sol)}</b> ({c.other.asOf ? day(c.other.asOf) : "undated"})
                      <br />
                      <DataByCg />
                      {v?.detail?.reconciliation.reported.coingecko?.receipt ? <span> · receipt {v.detail.reconciliation.reported.coingecko.receipt.id}</span> : null}
                    </div>
                  </div>
                );
              })}
              <Link className="more" href="/corrections">
                See every correction and CoinGecko data note
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="blk" id="method" aria-labelledby="method-h">
        <div className="wrap">
          <p className="eyebrow">How it&rsquo;s checked</p>
          <h2 id="method-h">Three steps, every hour.</h2>
          <ol className="steps">
            <li>
              <h3>Read what they reported</h3>
              <p>The latest filing for each company, set beside its CoinGecko public treasury entry, transaction history and holding chart. Every CoinGecko response is kept with its endpoint, time and SHA-256.</p>
            </li>
            <li>
              <h3>Read what the chain shows</h3>
              <p>Stake accounts on each company validator, grouped by withdraw authority; the company&rsquo;s stake pool supply and rate; Kamino obligations. Only accounts the company published or branded count as verifiable.</p>
            </li>
            <li>
              <h3>Flag the gap before the filing</h3>
              <p>Pool supply moves of 5% in a day, stake deactivations and new stake accounts become sentences about accounts, each with its confidence and the days left to the next mandatory filing.</p>
            </li>
          </ol>
          <div className="legend">
            <div>
              <ConfSwatch level="published" size={14} />
              <b>Published</b>by the company. Counts toward verifiable.
            </div>
            <div>
              <ConfSwatch level="branded" size={14} />
              <b>Company-branded</b>its named validator, LST or pool. Counts if it holds treasury only.
            </div>
            <div>
              <ConfSwatch level="third_party" size={14} />
              <b>Third-party label</b>from a tracker or explorer. Upper bound only.
            </div>
            <div>
              <ConfSwatch level="inferred" size={14} />
              <b>Inferred</b>by Stocktake from size, timing or validator. Upper bound only.
            </div>
            <div>
              <AreaSquare size={14} reported={1} verified={0} upper={0} reportedOnly />
              <b>Reported only</b>no company-published account to check.
            </div>
          </div>
          <p className="memo">
            {commits.length > 0
              ? `Daily commitments: each day's chain reads are hashed and posted as an SPL memo; the latest ${commits.length} are listed by the API.`
              : "Daily commitments: the API hashes each day's chain reads for an SPL memo on Solana. No commitment has been posted yet, so none is shown."}{" "}
            <Link href="/methodology" className="ul">
              Read the methodology
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
