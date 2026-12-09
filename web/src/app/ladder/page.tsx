import type { Metadata } from "next";
import Link from "next/link";
import { DataByCg } from "@/components/Cg";
import { CONF_WORD } from "@/components/marks";
import Waterline from "@/components/Waterline";
import { API_URL, combine, getCompanies, getLadder } from "@/lib/api";
import { fmt, usd, utc } from "@/lib/format";
import { KIND_WORD, pools } from "@/lib/ladder";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "The ladder: the price where treasuries become sellable",
  description: "Lenders' triggers from company filings and live Kamino liquidation prices, set against CoinGecko's SOL price. Drag the price to see how much SOL could become sellable.",
};

export default async function LadderPage() {
  const [ladder, companies] = await Promise.all([getLadder(), getCompanies()]);
  const L = ladder.data;
  const names = Object.fromEntries(companies.data.companies.map((c) => [c.id, c.name]));
  const origin = combine(ladder.origin, companies.origin);
  const live = L.solPrice?.usd ?? null;
  const ps = pools(L.legs);

  return (
    <main id="main" className="page">
      <div className="wrap">
        {!origin.live ? <p className="stale-banner">The live API did not answer. This page shows the snapshot of {utc(origin.readAt)}.</p> : null}
        {live != null ? (
          <Waterline legs={L.legs} live={live} names={names} liveAt={utc(L.solPrice!.at)} />
        ) : (
          <div className="phead">
            <h1>The price where treasuries become sellable.</h1>
            <p className="lede">The SOL price has not been read yet, so the ladder cannot be placed.</p>
          </div>
        )}

        <p className="note" style={{ marginTop: 40 }}>
          SOL price from <DataByCg label="CoinGecko" /> {L.solPrice ? <>(receipt {L.solPrice.receipt.id}, endpoint {L.solPrice.receipt.endpoint}). </> : null}
          How the total is counted, in the API&rsquo;s words: {L.method}{" "}
          {live != null ? (
            <a href={`${API_URL}/v1/ladder?price=${live}`}>Check the live total against the API</a>
          ) : null}
        </p>

        <section className="legs" aria-labelledby="legs-h">
          <h2 id="legs-h" style={{ fontSize: 38 }}>
            Every leg, with its computation
          </h2>
          <div className="lrow head" aria-hidden="true">
            <div>Collateral pool</div>
            <div>Trigger</div>
            <div>Confidence</div>
            <div>Computation, assumptions and source</div>
          </div>
          {ps.map((p) =>
            p.legs.map((l, j) => (
              <div className="lrow" key={l.label + l.triggerPriceUsd}>
                <div className="t">
                  {j === 0 ? (
                    <>
                      <b>{p.name.replace(" (onchain lending protocol)", "")}</b>
                      <span>
                        <Link href={`/c/${p.companyId}#loans`}>{names[p.companyId]}</Link> · {fmt(p.sol)} SOL
                      </span>
                    </>
                  ) : (
                    <span>{l.label.split(": ")[1]}</span>
                  )}
                </div>
                <div className="p">
                  <b className="num">{usd(l.triggerPriceUsd)}</b>
                  <span>
                    {KIND_WORD[l.kind] ?? l.kind} · {l.level === "hard" ? "a lender may sell" : "can still cure"}
                  </span>
                </div>
                <div className="c">
                  {CONF_WORD[l.confidence]}
                  <span>{l.basis === "live_onchain" ? "live from the chain" : "computed from the filing"}</span>
                </div>
                <div className="x">
                  <span className="calc">{l.computation}</span>
                  {j === 0
                    ? l.assumptions.map((a) => (
                        <span className="as" key={a}>
                          Assumption: {a}
                        </span>
                      ))
                    : null}
                  {j === 0 && l.confidence === "inferred" && l.assumptions.length === 0 ? <span className="as">Inferred: the link of this position to {names[p.companyId]} is not confirmed by the company.</span> : null}
                  {j === 0 ? (
                    <span className="as">
                      Source:{" "}
                      <a href={l.source.url} target="_blank" rel="noopener noreferrer">
                        {l.source.label}
                      </a>
                    </span>
                  ) : null}
                </div>
              </div>
            )),
          )}
        </section>

        <section className="legs" aria-labelledby="undis-h">
          <h2 id="undis-h" style={{ fontSize: 38 }}>
            Not on the ladder
          </h2>
          <p className="note" style={{ marginTop: 10 }}>
            SOL-secured debt the filings mention but do not price. It cannot be placed, so it is listed with the reason.
          </p>
          <div className="undis">
            {L.undisclosed.map((u) => (
              <div key={u.loanId}>
                <b>
                  {u.lender} → {names[u.companyId]}
                </b>
                {u.principalUsd != null ? `${usd(u.principalUsd, 0)}. ` : "Principal not disclosed. "}
                {u.reason[0].toUpperCase() + u.reason.slice(1)}.
                <span className="r">
                  {[...u.otherTriggers, ...u.notes].join(" ")}{" "}
                  <a href={u.source.url} target="_blank" rel="noopener noreferrer">
                    {u.source.label}
                  </a>
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
