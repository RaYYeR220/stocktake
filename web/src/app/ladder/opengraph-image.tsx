import { ImageResponse } from "next/og";
import { getLadder } from "@/lib/api";
import { fmt, usd } from "@/lib/format";
import { pools, totalsAt } from "@/lib/ladder";
import { OG_SIZE, TextCard, ogFonts } from "@/lib/og";

export const alt = "Stocktake ladder card: SOL that could become sellable at the live SOL price, from lenders' triggers and Kamino liquidation prices.";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 600;

export default async function Image() {
  const L = (await getLadder()).data;
  const p = L.solPrice?.usd ?? null;
  const ps = pools(L.legs);
  const t = p != null ? totalsAt(ps, p) : null;
  const at50 = totalsAt(ps, 50);
  return new ImageResponse(
    <TextCard
      kicker="Stocktake · the ladder"
      title={p != null && t ? `At SOL ${usd(p)}, ${fmt(t.total)} SOL could become sellable.` : "The price where treasuries become sellable."}
      line={`At $50 it would be ${fmt(at50.total)} SOL, ${fmt(at50.hard)} of it a lender may sell. Lenders' triggers from filings, Kamino liquidation prices from the chain.`}
    />,
    { ...size, fonts: await ogFonts() },
  );
}
