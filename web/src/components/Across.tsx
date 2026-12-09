import Link from "next/link";
import { compact, day, fmt, formShort, pct } from "@/lib/format";
import type { CompanyView } from "@/lib/view";
import { DataByCg } from "./Cg";
import { AreaSquare, CONF_WORD, ConfSwatch } from "./marks";

function Row({ v }: { v: CompanyView }) {
  const r = v.row;
  const ro = r.coverage === "reported_only";
  const href = `/c/${r.id}`;
  const fromCg = r.reportedFrom === "coingecko";
  const cgReceipt = v.detail?.reconciliation.reported.coingecko?.receipt;
  return (
    <div className={`row${ro ? " ro" : ""}`}>
      <div className="sq">
        <AreaSquare size={36} reported={r.reportedSol} verified={v.verified} upper={v.upper} conf={v.fillConf} reportedOnly={ro} />
      </div>
      <div className="nm">
        <Link href={href}>{r.name}</Link>
        <span>{r.ticker}</span>{" "}
        <span className={`badge${ro ? " dim" : ""}`}>{ro ? "reported only" : "watched"}</span>
      </div>
      <div className="c-rep">
        <span className="lbl-m">Reported</span>
        {r.reportedSol != null ? (
          <a className="big" href={v.reportedUrl ?? href} target={v.reportedUrl ? "_blank" : undefined} rel="noopener noreferrer">
            {fmt(r.reportedSol)}
          </a>
        ) : (
          <span className="big">not published</span>
        )}
        <span className="sm">
          {fromCg ? "CoinGecko" : "filing"}
          {r.reportedAsOf ? `, ${day(r.reportedAsOf)}` : ""}
        </span>
        {!fromCg && r.coingeckoSol != null ? (
          <span className="sm">
            CoinGecko {r.coingeckoSol === r.reportedSol ? "agrees" : fmt(r.coingeckoSol)}
          </span>
        ) : null}
        {r.coingeckoSol != null ? (
          <span className="sm" title={cgReceipt ? `${cgReceipt.endpoint}, fetched ${cgReceipt.fetchedAt}` : undefined}>
            <DataByCg />
          </span>
        ) : null}
      </div>
      <div className="c-ver">
        <span className="lbl-m">Verifiable on chain</span>
        {ro ? (
          <>
            <span className="big">not checkable</span>
            <span className="sm">no company-published accounts</span>
          </>
        ) : v.verified != null ? (
          <>
            <Link className="big" href={`${href}#accounts`}>
              {fmt(v.verified)}
            </Link>
            <span className="sm">{v.verified > 0 ? CONF_WORD[v.fillConf] : v.zeroWhy}</span>
          </>
        ) : (
          <span className="sm">no chain read yet</span>
        )}
      </div>
      <div className="c-ub">
        <span className="lbl-m">Upper bound, incl. inferred</span>
        {ro || v.upper == null ? (
          <span className="sm">—</span>
        ) : (
          <>
            <Link className="big" href={`${href}#accounts`}>
              {fmt(v.upper)}
            </Link>
            <span className="sm">{v.upperWhy}</span>
          </>
        )}
      </div>
      <div className="c-pct">
        <span className="lbl-m">Verified share</span>
        {ro || r.verifiablePct == null ? <span className="sm">—</span> : <span className="big">{pct(r.verifiablePct)}</span>}
      </div>
      <div className="c-conf">
        {ro ? (
          <div className="conf">
            <span>
              <ConfSwatch level="reported_only" /> reported only
            </span>
          </div>
        ) : (
          <div className="conf">
            {v.levels.length === 0 ? (
              <span>
                <ConfSwatch level="reported_only" /> nothing linked
              </span>
            ) : (
              v.levels.map((l) => (
                <span key={l.level}>
                  <ConfSwatch level={l.level} /> {CONF_WORD[l.level]} {compact(l.sol)}
                </span>
              ))
            )}
          </div>
        )}
      </div>
      <div className="c-nf">
        {r.nextFiling ? (
          <>
            <span className="big">{day(r.nextFiling.deadline)}</span>
            <span className="sm">
              {formShort(r.nextFiling.form)} · {r.nextFiling.daysUntil} days
            </span>
          </>
        ) : (
          <span className="sm">no filing calendar on file</span>
        )}
      </div>
    </div>
  );
}

export default function Across({ views }: { views: CompanyView[] }) {
  const sorted = [...views].sort((a, b) => (b.row.reportedSol ?? -1) - (a.row.reportedSol ?? -1));
  const watched = views.filter((v) => v.row.coverage === "watched");
  const rep = watched.reduce((s, v) => s + (v.row.reportedSol ?? 0), 0);
  const ver = watched.reduce((s, v) => s + (v.verified ?? 0), 0);
  const all = views.reduce((s, v) => s + (v.row.reportedSol ?? 0), 0);
  return (
    <>
      <div className="totals">
        <span>
          <b>{fmt(rep)}</b>SOL reported by the {watched.length} watched companies
        </span>
        <span>
          <b>{fmt(ver)}</b>({rep > 0 ? pct(ver / rep) : "—"}) verifiable at accounts they published or branded
        </span>
        <span>
          <b>{fmt(all)}</b>SOL reported by all {views.length} listed
        </span>
      </div>
      <div className="rows">
        <div className="row head" aria-hidden="true">
          <div aria-hidden="true" />
          <div>Company</div>
          <div>Reported SOL</div>
          <div>Verifiable on chain</div>
          <div>Upper bound, incl. inferred</div>
          <div>Verified share</div>
          <div className="c-conf">Confidence</div>
          <div className="c-nf">Next filing</div>
        </div>
        {sorted.map((v) => (
          <Row key={v.row.id} v={v} />
        ))}
      </div>
      <p className="note" style={{ marginTop: 16 }}>
        Each square is a company: its area is what it reported. The filled square is SOL at accounts it published or branded that hold treasury only; the dotted square adds inferred accounts and branded pools open to outside holders. Dashed: nothing published to check.
      </p>
    </>
  );
}
