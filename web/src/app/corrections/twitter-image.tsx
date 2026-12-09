import { ImageResponse } from "next/og";
import { getCompanies, getCorrections } from "@/lib/api";
import { fmt, pct } from "@/lib/format";
import { OG_SIZE, TextCard, ogFonts } from "@/lib/og";

export const alt = "Stocktake corrections card: where CoinGecko's public treasury figures and the latest filings disagree.";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 600;

export default async function Image() {
  const [c, cs] = await Promise.all([getCorrections(), getCompanies()]);
  const names = Object.fromEntries(cs.data.companies.map((x) => [x.id, x.name]));
  const top = [...c.data.corrections].sort((a, b) => Math.abs(b.diffPct) - Math.abs(a.diffPct))[0];
  return new ImageResponse(
    <TextCard
      kicker="Stocktake · corrections"
      title={top ? `${names[top.companyId]}: CoinGecko lists ${pct(Math.abs(top.diffPct))} ${top.diffPct > 0 ? "more" : "less"} than the latest filing.` : "Where CoinGecko and the filings disagree."}
      line={top ? `CoinGecko ${fmt(top.coingecko.sol)} SOL (${top.coingecko.asOf}); latest disclosure ${fmt(top.other.sol)} SOL (${top.other.asOf}).` : "Every company's CoinGecko figure beside its latest filing and the chain."}
    />,
    { ...size, fonts: await ogFonts() },
  );
}
