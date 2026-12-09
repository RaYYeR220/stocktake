import { Hono } from "hono";
import { cors } from "hono/cors";
import type { StEvent } from "./events.ts";
import type { Service } from "./service.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Items link to the site's company page when `siteUrl` is set, otherwise to the API. */
export function eventsRss(events: StEvent[], baseUrl: string, siteUrl?: string): string {
  const items = events
    .map((e) => {
      const link = siteUrl ? `${siteUrl}/c/${e.companyId}#event-${e.id}` : `${baseUrl}/v1/company/${e.companyId}#event-${e.id}`;
      const accounts = e.accounts.map((a) => `${a.role}: ${a.url}`).join("\n");
      return [
        "<item>",
        `<title>${esc(e.sentence.split(". ")[0]!.slice(0, 180))}</title>`,
        `<link>${esc(link)}</link>`,
        `<guid isPermaLink="false">stocktake-${e.id}</guid>`,
        `<pubDate>${new Date(e.at).toUTCString()}</pubDate>`,
        `<category>${esc(e.kind)}</category>`,
        `<description>${esc(`${e.sentence}\nConfidence: ${e.confidenceLabel}.\n${accounts}`)}</description>`,
        "</item>",
      ].join("");
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Stocktake: onchain alerts on SOL treasury companies</title>
<link>${esc(siteUrl ?? baseUrl)}</link>
<description>Stake deactivations, LST supply moves, new stake accounts and Kamino health at company-linked Solana accounts.</description>
${items}
</channel></rss>`;
}

function intParam(v: string | undefined, fallback: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : fallback;
}

export function createApp(svc: Service, opts: { publicUrl: string; siteUrl?: string; healthExtra?: () => Record<string, unknown> }) {
  const app = new Hono();
  app.use("/v1/*", cors({ origin: "*", allowMethods: ["GET"] }));

  app.get("/v1/health", (c) => c.json(svc.health(opts.healthExtra?.() ?? {})));
  app.get("/v1/companies", (c) => c.json({ companies: svc.companies(), solPrice: svc.solPrice() }));
  app.get("/v1/company/:id", (c) => {
    const r = svc.company(c.req.param("id"));
    return r ? c.json(r) : c.json({ error: "unknown company" }, 404);
  });
  app.get("/v1/ladder", (c) => {
    const p = c.req.query("price");
    let price: number | undefined;
    if (p !== undefined && p !== "") {
      price = Number(p);
      if (!Number.isFinite(price) || price <= 0 || price > 100_000) return c.json({ error: "price must be a positive number of USD" }, 400);
    }
    return c.json(svc.ladder(price));
  });
  app.get("/v1/events", (c) => {
    const company = c.req.query("company") || undefined;
    return c.json({ events: svc.events({ companyId: company, limit: intParam(c.req.query("limit"), 100, 500) }) });
  });
  app.get("/v1/events.rss", (c) => {
    const company = c.req.query("company") || undefined;
    const xml = eventsRss(svc.events({ companyId: company, limit: 50 }), opts.publicUrl, opts.siteUrl);
    return c.body(xml, 200, { "content-type": "application/rss+xml; charset=utf-8" });
  });
  app.get("/v1/corrections", (c) => c.json(svc.corrections()));
  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
