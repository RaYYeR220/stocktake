import type { Metadata } from "next";
import Link from "next/link";
import { DataByCg } from "@/components/Cg";
import { API_URL, combine, getCompanies, getCompany, getCorrections } from "@/lib/api";
import { day, dayYear, fmt, pct, utc } from "@/lib/format";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Corrections: where CoinGecko and the filings disagree",
  description: "Each company's CoinGecko public treasury figure beside its latest filing and what the Solana chain shows, with sources, dates and CoinGecko receipts.",
};

/** Two area-true outlines: CoinGecko's figure and the latest filing; the difference is hatched. */
function PairSquares({ a, b, id }: { a: number; b: number; id: string }) {
  const S = 196, big = Math.max(a, b);
  const sa = S * Math.sqrt(a / big), sb = S * Math.sqrt(b / big);
  return (
    <svg width={S + 2} height={S + 2} viewBox={`0 0 ${S + 2} ${S + 2}`} aria-hidden="true">
      <defs>
        <pattern id={`d${id}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#efebe3" strokeOpacity=".45" strokeWidth="1.2" />
        </pattern>
      </defs>
      <rect x={1} y={S + 1 - Math.max(sa, sb)} width={Math.max(sa, sb)} height={Math.max(sa, sb)} fill={`url(#d${id})`} />
      <rect x={1} y={S + 1 - Math.min(sa, sb)} width={Math.min(sa, sb)} height={Math.min(sa, sb)} fill="#171512" />
      <rect x={1.5} y={S + 1.5 - sa} width={sa - 1} height={sa - 1} fill="none" stroke="#efebe3" strokeOpacity=".7" strokeDasharray="3 2" />
      <rect x={1.5} y={S + 1.5 - sb} width={sb - 1} height={sb - 1} fill="none" stroke="#efebe3" strokeWidth="1.5" />
    </svg>
  );
}

export default async function CorrectionsPage() {
  const [corr, companies] = await Promise.all([getCorrections(), getCompanies()]);
  const details = await Promise.all(companies.data.companies.map((c) => getCompany(c.id)));
  const byId = Object.fromEntries(companies.data.companies.map((c, i) => [c.id, details[i]?.data ?? null]));
  const names = Object.fromEntries(companies.data.companies.map((c) => [c.id, c.name]));
  const origin = combine(corr.origin, companies.origin);
  const rows = [...companies.data.companies].sort((a, b) => (b.reportedSol ?? 0) - (a.reportedSol ?? 0));

  return (
    <main id="main" className="page">
      <div className="wrap">
        <header className="phead">
          <h1 className="enter">Where CoinGecko and the filings disagree.</h1>
          <p className="lede">
            CoinGecko&rsquo;s public treasury figure for each company, beside the company&rsquo;s latest disclosure and what the Solana chain shows at accounts it published or branded. A correction is listed when CoinGecko differs from a newer filing by more than {pct(corr.data.threshold, 0)}.
          </p>
          {!origin.live ? <p className="stale-banner">The live API did not answer. This page shows the snapshot of {utc(origin.readAt)}.</p> : null}
        </header>

        <div className="corr">
          {corr.data.corrections.map((c, i) => {
            const d = byId[c.companyId];
            const receipt = d?.reconciliation.reported.coingecko?.receipt;
            const more = c.diffPct > 0;
            return (
              <article key={c.companyId + c.kind}>
                <p className="eyebrow">
                  <Link href={`/c/${c.companyId}`} className="ul">
                    {names[c.companyId]}
                  </Link>
                </p>
                <h2>
                  CoinGecko lists {pct(Math.abs(c.diffPct))} {more ? "more" : "less"} than the latest {c.kind === "holdings_vs_filing" ? "filing" : "chain read"}.
                </h2>
                <div style={{ marginTop: 22, display: "flex", gap: 22, alignItems: "flex-end" }}>
                  <PairSquares a={c.coingecko.sol} b={c.other.sol} id={String(i)} />
                  <p className="note">Dashed: CoinGecko. Solid: the latest {c.kind === "holdings_vs_filing" ? "filing" : "chain read"}. Hatched: the difference. Areas are true to the SOL.</p>
                </div>
                <div className="vs">
                  <div>
                    <span className="k">CoinGecko</span>
                    <span>
                      <b className="num">{fmt(c.coingecko.sol)} SOL</b>
                      latest entry {c.coingecko.asOf ? dayYear(c.coingecko.asOf) : "undated"}
                      {c.coingecko.sourceUrl ? (
                        <>
                          {" "}
                          ·{" "}
                          <a href={c.coingecko.sourceUrl} target="_blank" rel="noopener noreferrer">
                            entry source
                          </a>
                        </>
                      ) : null}
                      <br />
                      {receipt ? (
                        <>
                          <a href={receipt.url} target="_blank" rel="noopener noreferrer">
                            {receipt.endpoint}
                          </a>
                          , fetched {utc(receipt.fetchedAt)}, receipt {receipt.id} ·{" "}
                        </>
                      ) : null}
                      <DataByCg />
                    </span>
                  </div>
                  <div>
                    <span className="k">{c.kind === "holdings_vs_filing" ? "Latest filing" : "Chain"}</span>
                    <span>
                      <b className="num">{fmt(c.other.sol)} SOL</b>
                      as of {c.other.asOf ? dayYear(c.other.asOf) : "undated"} ·{" "}
                      {c.other.url ? (
                        <a href={c.other.url} target="_blank" rel="noopener noreferrer">
                          {c.other.label}
                        </a>
                      ) : (
                        c.other.label
                      )}
                    </span>
                  </div>
                  {d?.reconciliation.observed.at ? (
                    <div>
                      <span className="k">Chain</span>
                      <span>
                        <b className="num">{fmt(d.reconciliation.observed.verifiableSol)} SOL</b>
                        verifiable at company-published or branded accounts; upper bound {fmt(d.reconciliation.observed.upperBoundSol)}. Read {utc(d.reconciliation.observed.at)}
                      </span>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        {corr.data.corrections.length === 0 ? <p className="lede">No CoinGecko figure differs from a newer filing by more than the threshold today.</p> : null}

        <section className="blk" style={{ paddingTop: 96 }} aria-labelledby="all-h">
          <h2 id="all-h" style={{ fontSize: 38 }}>
            Every company, three readings
          </h2>
          <div className="dq">
            {rows.map((r) => {
              const d = byId[r.id];
              const rec = d?.reconciliation;
              const cg = rec?.reported.coingecko;
              const f = rec?.reported.filing;
              return (
                <div className="row2" key={r.id}>
                  <Link href={`/c/${r.id}`}>
                    {r.name}
                    <span className="note" style={{ display: "block" }}>
                      {r.ticker} · {r.coverage === "watched" ? "watched" : "reported only"}
                    </span>
                  </Link>
                  <ul>
                    <li>
                      CoinGecko: <b className="num">{cg ? `${fmt(cg.sol)} SOL` : "not listed"}</b>
                      {cg?.asOf ? `, latest entry ${day(cg.asOf)}` : ""}
                      {cg?.receipt ? ` · receipt ${cg.receipt.id}` : ""} · <DataByCg label="CoinGecko API" />
                    </li>
                    <li>
                      Latest filing:{" "}
                      {f ? (
                        <>
                          <b className="num">{fmt(f.sol)} SOL</b> as of {day(f.asOf)} ·{" "}
                          <a href={f.source.url} target="_blank" rel="noopener noreferrer" className="ul">
                            {f.source.label}
                          </a>
                          {cg ? ` · CoinGecko ${cg.sol === f.sol ? "agrees" : `${((cg.sol - f.sol) / f.sol > 0 ? "+" : "") + pct((cg.sol - f.sol) / f.sol)}`}` : ""}
                        </>
                      ) : (
                        "not on file"
                      )}
                    </li>
                    <li>
                      Chain:{" "}
                      {rec?.observed.at ? (
                        <>
                          <b className="num">{fmt(rec.observed.verifiableSol)} SOL</b> verifiable, {fmt(rec.observed.upperBoundSol)} upper bound, read {utc(rec.observed.at)}
                        </>
                      ) : (
                        "no company-published accounts to read"
                      )}
                    </li>
                    {(corr.data.dataQuality.find((q) => q.companyId === r.id)?.notes ?? []).map((n) => (
                      <li key={n} className="note">
                        CoinGecko data note: {n}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="note" style={{ marginTop: 20 }}>
            Raw data: <a href={`${API_URL}/v1/corrections`}>/v1/corrections</a>. Data notes are computed by the API from CoinGecko&rsquo;s public treasury, transaction history and holding chart endpoints.
          </p>
        </section>
      </div>
    </main>
  );
}
