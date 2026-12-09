import Link from "next/link";
import { formShort, trimSentence, utc } from "@/lib/format";
import type { StEvent } from "@/lib/types";
import { eventDir, eventLinks } from "@/lib/view";
import { CONF_WORD, Lane } from "./marks";

export function EventItem({ e, companyName, showCompany = true }: { e: StEvent; companyName?: string; showCompany?: boolean }) {
  const links = eventLinks(e);
  return (
    <article className="evt" id={`event-${e.id}`}>
      <div>
        <Lane dir={eventDir(e)} inferred={e.confidence === "inferred"} />
      </div>
      <div>
        <time dateTime={e.at}>{utc(e.at)}</time>
        <p>{trimSentence(e.sentence)}</p>
        <div className="meta">
          <span className="lvl" style={{ marginLeft: 0 }}>
            {CONF_WORD[e.confidence]}
          </span>
          {showCompany && companyName ? <Link href={`/c/${e.companyId}`}>{companyName}</Link> : null}
          {e.nextFiling ? (
            <span>
              {formShort(e.nextFiling.form)} due {e.nextFiling.daysUntil} days later
            </span>
          ) : null}
          {links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer">
              {l.label}
            </a>
          ))}
        </div>
      </div>
    </article>
  );
}

export default function EventsFeed({ events, names, limit = 6 }: { events: StEvent[]; names: Record<string, string>; limit?: number }) {
  const list = [...events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  return (
    <div className="events">
      {list.map((e) => (
        <EventItem key={e.id} e={e} companyName={names[e.companyId]} />
      ))}
    </div>
  );
}
