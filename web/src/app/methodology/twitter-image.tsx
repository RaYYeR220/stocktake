import { ImageResponse } from "next/og";
import { OG_SIZE, TextCard, ogFonts } from "@/lib/og";

export const alt = "Stocktake methodology card.";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    <TextCard kicker="Stocktake · methodology" title="How it's checked." line="Filings and the CoinGecko public treasury API on one side, Solana stake accounts, pools and Kamino on the other. Four confidence levels, and receipts for every figure." />,
    { ...size, fonts: await ogFonts() },
  );
}
