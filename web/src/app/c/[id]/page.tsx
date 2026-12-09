import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DataByCg } from "@/components/Cg";
import { EventItem } from "@/components/EventsFeed";
import Freshness from "@/components/Freshness";
import OutAndBack from "@/components/hero/OutAndBack";
import { AreaSquare, CONF_WORD, ConfSwatch, Lane } from "@/components/marks";
import ReconChart from "@/components/ReconChart";
import { API_URL, combine, getCompanies, getCompany, getHealth, snapshotCompanyIds } from "@/lib/api";
import { compact, day, dayYear, fmt, formShort, pct, short, solscanAccount, trimSentence, usd, utc } from "@/lib/format";
import { KIND_WORD } from "@/lib/ladder";
import { buildReplay, lstEvents, replayableLst } from "@/lib/replay";
import type { CompanyDetail, Confidence, ObservedItem } from "@/lib/types";
import { companyView } from "@/lib/view";

export const revalidate = 60;

export function generateStaticParams() {
  return snapshotCompanyIds().map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const d = await getCompany(id);
  if (!d) return { title: "Company not found" };
  const r = d.data.reconciliation;
  const rep = r.reported.latest;
  const desc = rep
    ? `${d.data.company.name} reported ${fmt(rep.sol)} SOL (${rep.from === "filing" ? "filing" : "CoinGecko"}, ${rep.asOf}). ${r.observed.at ? `${fmt(r.observed.verifiableSol)} SOL is verifiable at accounts it published or branded.` : "It has published no onchain accounts to check."}`
    : `${d.data.company.name} on Stocktake.`;
  return { title: `${d.data.company.name} (${d.data.company.ticker})`, description: desc, openGraph: { title: `${d.data.company.name} · Stocktake`, description: desc }, twitter: { title: `${d.data.company.name} · Stocktake`, description: desc } };
}

const LEVELS: Confidence[] = ["published", "branded", "third_party", "inferred"];

/** What an account proves, and what it does not. */
function proves(i: ObservedItem, d: CompanyDetail): string {
  if (i.kind === "lst_pool") {
    const l = d.sources.lsts.find((x) => i.label.startsWith(x.symbol));
    return l?.treasuryShare === "whole"
      ? "Proves the SOL staked through a pool the company named and reported as its own."
      : "Proves the pool's size. It does not show how much of it belongs to the company, because outside holders can deposit.";
  }
  if (i.kind === "kamino_collateral") return "Proves the collateral and the debt on chain. The link to the company is " + (i.confidence === "inferred" ? "inferred, not confirmed by it." : CONF_WORD[i.confidence] + ".");
  return i.confidence === "inferred"
    ? "Proves the stake exists on the company's validator. It does not prove who owns it: the withdraw authority is not published by the company."
    : "Proves the stake under a withdraw authority the company " + (i.confidence === "published" ? "published." : "controls through its branded pool.");
}

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [loaded, companies, health] = await Promise.all([getCompany(id), getCompanies(), getHealth()]);
  if (!loaded) notFound();
  const d = loaded.data;
  const row = companies.data.companies.find((c) => c.id === d.company.id);
  if (!row) notFound();
  const v = companyView(row, d);
  const rec = d.reconciliation;
  const rep = rec.reported.latest;
  const cg = rec.reported.coingecko;
  const nf = d.nextFiling;
  const watched = d.company.coverage === "watched";
  const sym = replayableLst(d);
  const model = sym ? buildReplay(d, sym) : null;
  const origin = combine(loaded.origin, companies.origin);
  const names = Object.fromEntries(companies.data.companies.map((c) => [c.id, c.name]));
  const shortName = model?.companyShort ?? rec.sentences[0]?.split(" last reported")[0] ?? d.company.name;

  // Chart: only for pools the company reported as wholly its own.
  const wholeLst = d.timeline.lst.find((l) => l.treasuryShare === "whole" && l.daily.length > 5);
  const wholeLive = wholeLst ? d.onchain?.lsts.find((l) => l.symbol === wholeLst.symbol) : null;
  const verifiedFrom = (() => {
    const m = wholeLst?.historyNote ? /From (\w{3} \d{1,2} \d{4}) on/.exec(wholeLst.historyNote) : null;
    return m ? new Date(Date.parse(m[1] + " UTC")).toISOString().slice(0, 10) : null;
  })();

  // Moves story, newest first: API events, dated company statements, inferred accounts appearing.
  type Block = { at: string; kind: "event" | "statement" | "account"; node: React.ReactNode };
  const blocks: Block[] = [];
  const gateAddr = d.sources.lsts[0]?.withdrawAuthority ?? null;
  const gateAccts = (d.onchain?.validators ?? []).flatMap((x) => x.stakeAccounts).filter((a) => a.withdrawer === gateAddr);
  for (const e of d.events) {
    let extra: React.ReactNode = null;
    if (e.kind === "lst_supply_change") {
      const out = (e.amounts.change ?? 0) < 0;
      const sym2 = e.accounts.find((a) => a.role.endsWith(" mint"))?.role.replace(" mint", "") ?? "";
      const rate = d.onchain?.lsts.find((l) => l.symbol === sym2)?.pool?.rate ?? null;
      const match = !out && rate ? gateAccts.find((a) => Math.abs(((e.amounts.change ?? 0) * rate) / a.sol - 1) < 0.01) : null;
      extra = (
        <div className={match ? "q" : "a"}>
          {match ? <span>Who deposited</span> : null}A wallet {out ? `redeemed the ${sym2}` : `deposited into the pool`}. No wallet in this transaction is publicly tied to {shortName} in Stocktake&rsquo;s sources, so no {out ? "seller" : "buyer"} is named.
          {match ? (
            <>
              {" "}
              Stake account{" "}
              <a href={solscanAccount(match.address)} target="_blank" rel="noopener noreferrer" className="addr">
                {short(match.address)}
              </a>{" "}
              holds {fmt(match.sol)} SOL ({match.status}
              {match.activationEpoch != null ? `, epoch ${match.activationEpoch}` : ""}) under the pool&rsquo;s withdraw authority{" "}
              <a href={solscanAccount(gateAddr!)} target="_blank" rel="noopener noreferrer" className="addr">
                {short(gateAddr!)}
              </a>
              .
            </>
          ) : null}
        </div>
      );
    }
    const unverified = verifiedFrom && e.kind === "lst_supply_change" && e.at.slice(0, 10) < verifiedFrom;
    blocks.push({
      at: e.at,
      kind: "event",
      node: (
        <div className="mv" id={`event-${e.id}`} key={e.id}>
          <div>
            <Lane dir={e.kind === "lst_supply_change" ? ((e.amounts.change ?? 0) < 0 ? 1 : -1) : e.kind === "stake_deactivation" ? 1 : 0} inferred={e.confidence === "inferred"} />
          </div>
          <div>
            <time dateTime={e.at}>
              {utc(e.at)}
              {unverified ? <span className="flag">unverified history</span> : null}
            </time>
            <p className="s">{trimSentence(e.sentence)}</p>
            <p className="a">
              {e.amounts.change != null ? (
                <>
                  <b>
                    {(e.amounts.change ?? 0) < 0 ? "−" : "+"}
                    {fmt(Math.abs(e.amounts.change))}
                  </b>{" "}
                  ·{" "}
                </>
              ) : null}
              {CONF_WORD[e.confidence]}
              {e.nextFiling ? ` · ${formShort(e.nextFiling.form)} due ${e.nextFiling.daysUntil} days later` : ""}
              {e.accounts
                .filter((a) => a.role === "transaction" || a.role === "stake account" || a.role === "withdraw authority")
                .map((a) => (
                  <span key={a.address}>
                    {" · "}
                    <a href={a.url} target="_blank" rel="noopener noreferrer">
                      {a.role === "transaction" ? "Solscan" : `${a.role} ${short(a.address)}`}
                    </a>
                  </span>
                ))}
            </p>
            {extra}
          </div>
        </div>
      ),
    });
  }
  for (const n of d.company.notes) {
    const m = /^(\w{3} \d{1,2} \d{4}): (.*)$/.exec(n);
    if (!m) continue;
    const at = new Date(Date.parse(m[1] + " UTC") + 12 * 3_600_000).toISOString();
    blocks.push({
      at,
      kind: "statement",
      node: (
        <div className="mv stmt" key={n}>
          <div>
            <svg width="120" height="28" aria-hidden="true">
              <line x1="10" y1="14" x2="34" y2="14" stroke="#efebe3" strokeOpacity=".4" />
            </svg>
          </div>
          <div>
            <time>{day(at)} · company statement</time>
            <p className="s">{m[2]}</p>
          </div>
        </div>
      ),
    });
  }
  for (const w of d.sources.withdrawAuthorities) {
    if (w.confidence !== "inferred" || !w.source.asOf) continue;
    const g = d.onchain?.validators.flatMap((x) => x.linked).find((l) => l.withdrawer === w.address);
    const at = w.source.asOf + "T12:00:00.000Z";
    blocks.push({
      at,
      kind: "account",
      node: (
        <div className="mv" key={w.address}>
          <div>
            <Lane dir={0} inferred />
          </div>
          <div>
            <time>{day(at)} · inferred</time>
            <p className="s">
              {w.label}
              {g ? `: ${fmt(g.total)} SOL in ${g.accounts} account${g.accounts > 1 ? "s" : ""} now.` : "."}
            </p>
            <p className="a">
              Withdraw authority{" "}
              <a href={solscanAccount(w.address)} target="_blank" rel="noopener noreferrer">
                {short(w.address)}
              </a>{" "}
              · <a href={w.source.url} target="_blank" rel="noopener noreferrer">{w.source.label}</a>
            </p>
            {w.note ? <div className="q"><span>Why inferred</span>{w.note} It counts toward the upper bound only.</div> : null}
          </div>
        </div>
      ),
    });
  }
  blocks.sort((a, b) => b.at.localeCompare(a.at));
  const recent = verifiedFrom ? blocks.filter((b) => b.at.slice(0, 10) >= verifiedFrom) : blocks;
  const older = verifiedFrom ? blocks.filter((b) => b.at.slice(0, 10) < verifiedFrom) : [];

  // Accounts grouped by confidence.
  const items = rec.observed.items;
  const legs = d.ladder.legs;
  const legGroups = [...new Set(legs.map((l) => l.group))];
  const gaps: string[] = [
    ...d.company.notes.filter((n) => !/^\w{3} \d{1,2} \d{4}:/.test(n)),
    ...d.sources.lsts.filter((l) => l.treasuryShare === "unknown_share").map((l) => `${l.symbol}: ${l.note ?? "pool open to outside holders; the company's share is not published."}`),
    ...d.ladder.undisclosed.map((u) => `${u.lender}: ${u.reason}${u.principalUsd ? ` (principal ${usd(u.principalUsd, 0)})` : ""}.`),
    ...(wholeLst?.historyNote ? [`${wholeLst.symbol} history: ${wholeLst.historyNote}`] : []),
    ...d.coingecko.dataQuality.map((q) => `CoinGecko: ${q}`),
  ];
  if (!watched) gaps.unshift("No company-published onchain accounts: only its filings and CoinGecko can be checked.");
  if (rec.observed.items.some((i) => i.confidence === "inferred")) gaps.push("Inferred accounts are counted in the upper bound only, never as verified.");

  return (
    <main id="main" className="page">
      <div className="mini">
        <div className="in">
          <span className="nm">
            {d.company.name} · {d.company.ticker}
          </span>
          <span>
            Reported <b>{rep ? fmt(rep.sol) : "not published"}</b>
          </span>
          {watched ? (
            <span>
              Verifiable <b>{fmt(rec.observed.verifiableSol)}</b>
              {rec.verifiablePct != null ? ` (${pct(rec.verifiablePct)})` : ""}
            </span>
          ) : null}
          <span>
            Next filing <b>{nf ? `${formShort(nf.form)} · ${day(nf.deadline)}` : "no calendar"}</b>
            {nf ? ` (${nf.daysUntil} days)` : ""}
          </span>
        </div>
      </div>

      <div className="col">
        <header className="chead">
          <p className="crumbs">
            <Link href="/#companies">Companies</Link> / {d.company.ticker}
          </p>
          <h1 className="enter">{d.company.name}</h1>
          <div className="meta enter d1">
            <span className={`badge${watched ? "" : " dim"}`}>{watched ? "watched" : "reported only"}</span>
            <span>
              {d.company.ticker} · {d.company.exchange}
            </span>
            {nf ? (
              <span>
                {formShort(nf.form)} for the period ending {dayYear(nf.periodEnd)} is due {dayYear(nf.deadline)}, in {nf.daysUntil} days
              </span>
            ) : (
              <span>no filing calendar on file</span>
            )}
          </div>
          {!origin.live ? <p className="stale-banner">The live API did not answer. This page shows the snapshot of {utc(origin.readAt)}.</p> : null}
        </header>

        {model ? (
          <figure className="figc" id="moves-object">
            <OutAndBack model={model} variant="figure" idPrefix={`c-${d.company.id}`} />
          </figure>
        ) : (
          <div className="bigsq">
            <AreaSquare pad={false} size={220} reported={rep?.sol ?? null} verified={v.verified} upper={v.upper} conf={v.fillConf} reportedOnly={!watched} title={`Reported ${rep ? fmt(rep.sol) : "nothing"} SOL as an outline; verifiable ${fmt(v.verified ?? 0)} SOL as the fill`} />
            <div className="why">
              <p>
                The outline is what {shortName} reported: <b>{rep ? `${fmt(rep.sol)} SOL` : "nothing published"}</b>.
              </p>
              <p>
                {watched
                  ? rec.observed.verifiableSol > 0
                    ? `The fill is ${fmt(rec.observed.verifiableSol)} SOL at accounts it published or branded.`
                    : `There is no fill: ${v.zeroWhy}.`
                  : "There is no fill: it has published no onchain accounts, so only its filings and CoinGecko can be read."}
              </p>
              {watched && rec.observed.upperBoundSol > 0 ? <p>The dotted square is the upper bound, {fmt(rec.observed.upperBoundSol)} SOL: {v.upperWhy}.</p> : null}
            </div>
          </div>
        )}


        <div>

          <div className={`figs${model ? "" : " nosq"}`}>
            <div className="fsq">
              <AreaSquare size={68} reported={rep?.sol ?? null} verified={v.verified} upper={v.upper} conf={v.fillConf} reportedOnly={!watched} title={`Area-true square: reported ${rep ? fmt(rep.sol) : "nothing"}, verifiable ${fmt(v.verified ?? 0)}, upper bound ${fmt(v.upper ?? 0)}`} />
            </div>
            <div className="f">
              <div className="k">Reported</div>
              <div className="v">{rep ? fmt(rep.sol) : "not published"}</div>
              <div className="s">
                {rep ? (
                  <>
                    {rep.sourceUrl ? (
                      <a href={rep.sourceUrl} target="_blank" rel="noopener noreferrer">
                        {rep.from === "filing" ? rec.reported.filing?.source.label ?? "filing" : "CoinGecko entry source"}
                      </a>
                    ) : rep.from === "filing" ? "filing" : "CoinGecko"}
                    , as of {rep.asOf ? day(rep.asOf) : "an undated entry"}
                  </>
                ) : null}
                {cg ? (
                  <>
                    <br />
                    CoinGecko {cg.sol === rep?.sol ? "agrees" : `lists ${fmt(cg.sol)}`}
                    {cg.asOf ? ` (${day(cg.asOf)})` : ""} · <DataByCg />
                  </>
                ) : null}
              </div>
            </div>
            <div className="f">
              <div className="k">Verifiable on chain</div>
              <div className="v">{watched ? fmt(rec.observed.verifiableSol) : "—"}</div>
              <div className="s">
                {watched ? (rec.observed.verifiableSol > 0 ? `${pct(rec.verifiablePct ?? 0)} of reported · ${CONF_WORD[v.fillConf]}` : v.zeroWhy) : "no company-published accounts"}
              </div>
            </div>
            <div className="f ub">
              <div className="k">Upper bound, incl. inferred</div>
              <div className="v">{watched ? fmt(rec.observed.upperBoundSol) : "—"}</div>
              <div className="s">{watched ? v.upperWhy : ""}</div>
            </div>
          </div>
          <div className="csents">
            {rec.sentences.map((s) => (
              <p key={s}>{s}</p>
            ))}
            {rec.observed.at ? (
              <p className="note" style={{ marginTop: 10 }}>
                <Freshness api={API_URL} lastChainSnapshot={health.data.lastChainSnapshot} lastCgPull={health.data.lastCgPull} live={origin.live} readAt={origin.readAt} pageChainAt={rec.observed.at} />
              </p>
            ) : null}
          </div>
        </div>

        {wholeLst && wholeLive?.pool ? (
          <section className="csec" aria-labelledby="chart-h">
            <h2 id="chart-h">Reported, and what the chain shows</h2>
            <ReconChart
              symbol={wholeLst.symbol}
              rate={wholeLive.pool.rate}
              daily={wholeLst.daily}
              disclosures={d.timeline.disclosures}
              moves={lstEvents(d, wholeLst.symbol).map((e) => ({ at: e.at, out: (e.amounts.change ?? 0) < 0 }))}
              deadline={nf ? { form: formShort(nf.form), date: nf.deadline } : null}
              verifiedFrom={verifiedFrom}
            />
            <p className="note">
              Line and fill: SOL at the company-branded pool {wholeLst.symbol}, its daily supply valued at today&rsquo;s pool rate of {wholeLive.pool.rate.toFixed(4)} SOL. Step line: the latest reported figure on each day. Cyan ticks: supply moves.
              {verifiedFrom ? ` Hatched: before ${day(verifiedFrom)} the reconstructed supply is flagged unverified by the API.` : ""}
            </p>
            <details className="older">
              <summary>Show the daily numbers</summary>
              <div className="src">
                <ul>
                  {[...wholeLst.daily]
                    .reverse()
                    .slice(0, 30)
                    .map((x) => (
                      <li key={x.day}>
                        <span>
                          {dayYear(x.day)}
                          {verifiedFrom && x.day < verifiedFrom ? " · unverified" : ""}
                        </span>
                        <span>
                          {fmt(x.supply)} {wholeLst.symbol} = {fmt(x.supply * wholeLive.pool!.rate)} SOL
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            </details>
          </section>
        ) : null}

        <section className="csec" id="moves" aria-labelledby="moves-h">
          <h2 id="moves-h">Moves</h2>
          <p className="note">
            Each block is one change the API flagged at an account tied to {shortName}: a pool supply move of 5% or more within a day, stake deactivating, or a new stake account on its validator. The subject is always the account.
          </p>
          {recent.length === 0 && older.length === 0 ? (
            <p className="note" style={{ marginTop: 18, color: "var(--ink2)" }}>
              No move at a company-published or company-branded account is on record.
            </p>
          ) : null}
          <div style={{ marginTop: 20 }}>{recent.map((b) => b.node)}</div>
          {older.length ? (
            <details className="older">
              <summary>
                Earlier moves ({older.length}): before {day(verifiedFrom!)} the supply history is flagged unverified
              </summary>
              {older.map((b) => b.node)}
            </details>
          ) : null}
        </section>

        <section className="csec" id="accounts" aria-labelledby="accounts-h">
          <h2 id="accounts-h">Accounts, by confidence</h2>
          <p className="note">Only accounts the company published or branded, holding treasury only, count as verifiable. Everything else counts toward the upper bound.</p>
          {!watched || items.length === 0 ? (
            <p className="note" style={{ marginTop: 18, color: "var(--ink2)" }}>
              {watched ? "No account tied to the company holds SOL in the latest chain read." : "The company has published no onchain accounts. Nothing here can be checked against the chain."}
            </p>
          ) : null}
          {LEVELS.map((lvl) => {
            const its = items.filter((i) => i.confidence === lvl);
            if (!its.length) return null;
            return (
              <div className="grp" key={lvl}>
                <h3>
                  <ConfSwatch level={lvl} size={12} /> {CONF_WORD[lvl]}
                  <span className="tot">{fmt(its.reduce((s, i) => s + i.sol, 0))} SOL</span>
                </h3>
                {its.map((i) => (
                  <div key={i.account}>
                    <div className="acct">
                      <div>
                        <div className="t">
                          {i.label}
                          <br />
                          <a href={i.url} target="_blank" rel="noopener noreferrer" className="addr">
                            {short(i.account)}
                          </a>
                        </div>
                        <div className="n">{proves(i, d)}</div>
                        {i.note ? <div className="n">{i.note}</div> : null}
                      </div>
                      <div className="v">
                        <b>{fmt(i.sol)} SOL</b>
                        <span>{i.countsTowardTreasury && (lvl === "published" || lvl === "branded") ? "counts as verifiable" : "upper bound only"}</span>
                      </div>
                    </div>
                    {i.kind === "lst_pool"
                      ? gateAccts.map((s) => (
                          <div className="acct sub" key={s.address}>
                            <div>
                              <div className="t">
                                Stake account{" "}
                                <a href={solscanAccount(s.address)} target="_blank" rel="noopener noreferrer" className="addr">
                                  {short(s.address)}
                                </a>
                              </div>
                              <div className="n">
                                under the pool&rsquo;s withdraw authority {short(s.withdrawer)} · {s.status}
                                {s.activationEpoch != null ? ` · activation epoch ${s.activationEpoch}` : ""}
                              </div>
                            </div>
                            <div className="v">
                              <b>{fmt(s.sol)} SOL</b>
                              <span>{s.status}</span>
                            </div>
                          </div>
                        ))
                      : null}
                  </div>
                ))}
              </div>
            );
          })}
          {(d.onchain?.validators ?? []).length ? (
            <div className="grp">
              <h3>
                <ConfSwatch level="unattributed" size={12} /> Validators the company runs, and who else delegates there
              </h3>
              <p>Delegating to a company validator is not ownership. These are context, never counted.</p>
              {d.onchain!.validators.map((val) => (
                <div key={val.vote}>
                  <div className="acct">
                    <div>
                      <div className="t">
                        Validator &ldquo;{val.name}&rdquo;{" "}
                        <a href={solscanAccount(val.vote)} target="_blank" rel="noopener noreferrer" className="addr">
                          {short(val.vote)}
                        </a>
                      </div>
                      <div className="n">
                        {CONF_WORD[val.confidence]} · {val.accounts} stake accounts delegate here
                        {d.sources.validators.find((s) => s.vote === val.vote)?.note ? `. ${d.sources.validators.find((s) => s.vote === val.vote)!.note}` : ""}
                      </div>
                    </div>
                    <div className="v">
                      <b>{fmt(val.totals.active)} SOL</b>
                      <span>
                        active{val.totals.activating >= 1 ? `, +${compact(val.totals.activating)} activating` : ""}
                        {val.totals.deactivating >= 1 ? `, ${compact(val.totals.deactivating)} deactivating` : ""}
                      </span>
                    </div>
                  </div>
                  {val.topUnattributed.slice(0, 3).map((u) => (
                    <div className="acct sub" key={u.withdrawer}>
                      <div>
                        <div className="t">
                          Withdrawer{" "}
                          <a href={solscanAccount(u.withdrawer)} target="_blank" rel="noopener noreferrer" className="addr">
                            {short(u.withdrawer)}
                          </a>
                        </div>
                        <div className="n">
                          unattributed · {u.accounts} account{u.accounts > 1 ? "s" : ""}
                          {u.deactivating >= 1 ? ` · ${compact(u.deactivating)} deactivating` : ""}
                        </div>
                      </div>
                      <div className="v">
                        <b>{fmt(u.total)} SOL</b>
                        <span>not counted</span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="csec" id="loans" aria-labelledby="loans-h">
          <h2 id="loans-h">Loans and ladder legs</h2>
          <p className="note">
            Trigger prices are computed from the filings, or read live from Kamino. The computation and every assumption are printed as the API returns them. <Link href="/ladder">Open the ladder</Link>
          </p>
          {legGroups.length === 0 && d.ladder.undisclosed.length === 0 ? (
            <p className="note" style={{ marginTop: 18, color: "var(--ink2)" }}>
              No SOL-secured loan is disclosed.
            </p>
          ) : null}
          <div style={{ marginTop: 18 }}>
            {legs.map((l, i) => {
              const first = i === 0 || legs[i - 1].group !== l.group;
              return (
                <div className="leg" key={l.label + l.triggerPriceUsd}>
                  <div className="top">
                    <span>{l.label}</span>
                    <span style={{ whiteSpace: "nowrap" }}>
                      <b>{usd(l.triggerPriceUsd)}</b> · {l.level === "hard" ? "a lender may sell" : "margin call"} · {CONF_WORD[l.confidence]}
                    </span>
                  </div>
                  <span className="calc">
                    {fmt(l.sol)} SOL collateral · {l.computation}
                  </span>
                  {first ? (
                    <div className="as">
                      {l.assumptions.map((a) => (
                        <span key={a}>
                          Assumption: {a}{" "}
                        </span>
                      ))}
                      Source:{" "}
                      <a href={l.source.url} target="_blank" rel="noopener noreferrer">
                        {l.source.label}
                      </a>
                      {l.basis === "live_onchain" ? " · live from the chain" : ""}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {d.ladder.undisclosed.map((u) => (
              <div className="leg" key={u.loanId}>
                <div className="top">
                  <span>{u.lender}</span>
                  <span style={{ whiteSpace: "nowrap" }}>not on the ladder</span>
                </div>
                <div className="as">
                  {u.reason[0].toUpperCase() + u.reason.slice(1)}.{u.otherTriggers.length ? ` Other triggers: ${u.otherTriggers.join("; ")}.` : ""} {u.notes.join(" ")} Source:{" "}
                  <a href={u.source.url} target="_blank" rel="noopener noreferrer">
                    {u.source.label}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="csec" id="sources" aria-labelledby="sources-h">
          <h2 id="sources-h">Sources</h2>
          <div className="src">
            <h3>Filings and CoinGecko entries</h3>
            <ul>
              {[...d.timeline.disclosures]
                .sort((a, b) => b.at.localeCompare(a.at))
                .map((x) => (
                  <li key={x.at + x.from + x.sol}>
                    <span>
                      {dayYear(x.at)} ·{" "}
                      {x.source.url ? (
                        <a href={x.source.url} target="_blank" rel="noopener noreferrer">
                          {x.from === "filing" ? x.source.label : "CoinGecko transaction source"}
                        </a>
                      ) : (
                        x.source.label
                      )}
                      {x.from === "coingecko" ? (
                        <>
                          {" "}
                          · <DataByCg />
                        </>
                      ) : null}
                    </span>
                    <span>{fmt(x.sol)} SOL</span>
                  </li>
                ))}
            </ul>
            <h3>CoinGecko receipts</h3>
            <ul>
              {d.coingecko.receipts.map((r) => (
                <li key={r.id}>
                  <span>
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      {r.endpoint}
                    </a>{" "}
                    · fetched {utc(r.fetchedAt)}
                    <br />
                    <code>sha256 {r.bodySha256}</code>
                  </span>
                  <span>receipt {r.id}</span>
                </li>
              ))}
              {d.coingecko.tokenizedShares
                .filter((t) => t.receipt)
                .map((t) => (
                  <li key={t.mint}>
                    <span>
                      <a href={t.receipt!.url} target="_blank" rel="noopener noreferrer">
                        {t.receipt!.endpoint}
                      </a>{" "}
                      · {t.symbol} tokenized shares by {t.issuer} · fetched {utc(t.receipt!.fetchedAt)}
                    </span>
                    <span>{typeof t.price?.priceUsd === "number" ? usd(t.price.priceUsd) : "no price"}</span>
                  </li>
                ))}
              {d.coingecko.receipts.length === 0 ? (
                <li>
                  <span>No CoinGecko response is stored for this company yet.</span>
                  <span />
                </li>
              ) : null}
            </ul>
            {d.sources.validators.length + d.sources.lsts.length + d.sources.withdrawAuthorities.length + d.sources.kamino.length > 0 ? (
              <>
                <h3>Validators, pools, withdraw authorities and Kamino</h3>
                <ul>
                  {d.sources.validators.map((x) => (
                    <li key={x.vote}>
                      <span>
                        Validator {x.name} · <a href={x.source.url} target="_blank" rel="noopener noreferrer">{x.source.label}</a>
                      </span>
                      <span>{CONF_WORD[x.confidence]}</span>
                    </li>
                  ))}
                  {d.sources.lsts.map((x) => (
                    <li key={x.mint}>
                      <span>
                        {x.symbol} · <a href={x.source.url} target="_blank" rel="noopener noreferrer">{x.source.label}</a>
                      </span>
                      <span>{CONF_WORD[x.confidence]}</span>
                    </li>
                  ))}
                  {d.sources.withdrawAuthorities.map((x) => (
                    <li key={x.address}>
                      <span>
                        {x.label} · <a href={x.source.url} target="_blank" rel="noopener noreferrer">{x.source.label}</a>
                      </span>
                      <span>{CONF_WORD[x.confidence]}</span>
                    </li>
                  ))}
                  {d.sources.kamino.map((x) => (
                    <li key={x.address}>
                      <span>
                        Kamino obligation {short(x.address)} · <a href={x.source.url} target="_blank" rel="noopener noreferrer">{x.source.label}</a>
                        {x.note ? <><br />{x.note}</> : null}
                      </span>
                      <span>{CONF_WORD[x.confidence]}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {d.sources.filingCalendar ? (
              <>
                <h3>Filing calendar</h3>
                <ul>
                  <li>
                    <span>
                      <a href={d.sources.filingCalendar.source.url} target="_blank" rel="noopener noreferrer">
                        {d.sources.filingCalendar.source.label}
                      </a>
                    </span>
                    <span>{d.sources.filingCalendar.filerCategory ?? ""}</span>
                  </li>
                </ul>
              </>
            ) : null}
            {d.company.notes.some((n) => /^\w{3} \d{1,2} \d{4}:/.test(n)) ? (
              <>
                <h3>Company statements</h3>
                <ul>
                  {d.company.notes
                    .filter((n) => /^\w{3} \d{1,2} \d{4}:/.test(n))
                    .map((n) => (
                      <li key={n}>
                        <span>{n}</span>
                        <span />
                      </li>
                    ))}
                </ul>
              </>
            ) : null}
            <h3>Raw data</h3>
            <ul>
              <li>
                <span>
                  <a href={`${API_URL}/v1/company/${d.company.id}`}>{`/v1/company/${d.company.id}`}</a> · everything on this page as JSON
                </span>
                <span>
                  <a href={`${API_URL}/v1/events.rss?company=${d.company.id}`}>RSS</a>
                </span>
              </li>
            </ul>
          </div>
        </section>

        <section className="csec" id="gaps" aria-labelledby="gaps-h">
          <h2 id="gaps-h">What cannot be checked</h2>
          <ul className="gaps">
            {gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
          <p className="note" style={{ marginTop: 22 }}>
            Other companies: {companies.data.companies.filter((c) => c.id !== d.company.id).slice(0, 11).map((c, i) => (
              <span key={c.id}>
                {i ? ", " : ""}
                <Link href={`/c/${c.id}`}>{names[c.id]}</Link>
              </span>
            ))}
          </p>
        </section>
      </div>
    </main>
  );
}
