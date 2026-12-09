import { ImageResponse } from "next/og";
import { getCompany, getEvents } from "@/lib/api";
import { MovesCard, OG_SIZE, TextCard, ogFonts } from "@/lib/og";
import { buildReplay, replayableLst } from "@/lib/replay";

export const alt = "Stocktake share card: a company-branded stake pool's supply moves, drawn as grains through its withdraw authority, with the dates and amounts from the chain.";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 600;

export default async function Image() {
  const events = await getEvents();
  const latest = [...events.data.events].filter((e) => e.kind === "lst_supply_change").sort((a, b) => b.at.localeCompare(a.at))[0];
  const d = latest ? await getCompany(latest.companyId) : null;
  const sym = d ? replayableLst(d.data) : null;
  const m = d && sym ? buildReplay(d.data, sym) : null;
  return new ImageResponse(
    m ? <MovesCard m={m} /> : <TextCard kicker="Stocktake" title="Is the treasury still there?" line="What SOL-treasury companies reported, beside what the Solana chain shows." />,
    { ...size, fonts: await ogFonts() },
  );
}
