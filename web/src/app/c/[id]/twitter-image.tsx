import { ImageResponse } from "next/og";
import { getCompanies, getCompany, snapshotCompanyIds } from "@/lib/api";
import { fmt, pct } from "@/lib/format";
import { CompanyCard, MovesCard, OG_SIZE, TextCard, ogFonts } from "@/lib/og";
import { buildReplay, replayableLst } from "@/lib/replay";

export const alt = "Stocktake company card: what the company reported beside what the Solana chain shows at accounts it published or branded.";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 600;

export function generateStaticParams() {
  return snapshotCompanyIds().map((id) => ({ id }));
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, cs] = await Promise.all([getCompany(id), getCompanies()]);
  const fonts = await ogFonts();
  if (!d) return new ImageResponse(<TextCard kicker="Stocktake" title="Company not found" line="This company is not on Stocktake's list." />, { ...size, fonts });
  const sym = replayableLst(d.data);
  const m = sym ? buildReplay(d.data, sym) : null;
  if (m && d.data.sources.lsts.find((l) => l.symbol === sym)?.treasuryShare === "whole") return new ImageResponse(<MovesCard m={m} />, { ...size, fonts });
  const r = d.data.reconciliation;
  const row = cs.data.companies.find((c) => c.id === d.data.company.id);
  const ro = d.data.company.coverage === "reported_only";
  const rep = r.reported.latest;
  const line = ro
    ? "Has published no onchain accounts. Only its filings and CoinGecko can be read."
    : r.observed.verifiableSol > 0
      ? `${fmt(r.observed.verifiableSol)} SOL (${pct(r.verifiablePct ?? 0)}) sits at accounts it published or branded.`
      : (r.sentences[1] ?? "None of the reported SOL can be matched to a treasury-only account.");
  return new ImageResponse(
    <CompanyCard
      name={d.data.company.name}
      ticker={d.data.company.ticker}
      reported={rep?.sol ?? null}
      reportedFrom={rep ? (rep.from === "filing" ? `filing, ${rep.asOf}` : `CoinGecko, ${rep.asOf}`) : "none"}
      verified={ro ? null : r.observed.verifiableSol}
      upper={ro ? null : r.observed.upperBoundSol}
      reportedOnly={ro || !row}
      line={line}
      chainAt={r.observed.at}
    />,
    { ...size, fonts },
  );
}
