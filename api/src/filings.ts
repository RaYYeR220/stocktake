import type { FilingCalendar } from "./companies.ts";

export interface FilingDeadline {
  form: string;
  periodEnd: string;
  deadline: string;
  daysUntil: number;
}

const DAY = 86_400_000;

function lastDayOfMonth(year: number, month0: number): number {
  return Date.UTC(year, month0 + 1, 0);
}

/** Weekend deadlines move to the next Monday (federal holidays are not modelled). */
function rollToBusinessDay(ms: number): number {
  const d = new Date(ms).getUTCDay();
  if (d === 6) return ms + 2 * DAY;
  if (d === 0) return ms + DAY;
  return ms;
}

/** Quarter ends (UTC midnight ms) around `year` for a month-end fiscal year end. */
function periodEnds(cal: FilingCalendar, fromYear: number, toYear: number): Array<{ ms: number; annual: boolean }> {
  const fyeMonth0 = Number(cal.fiscalYearEnd.slice(0, 2)) - 1;
  const out: Array<{ ms: number; annual: boolean }> = [];
  for (let y = fromYear; y <= toYear; y++) {
    for (let k = 0; k < 4; k++) {
      const m = (fyeMonth0 + 3 * k) % 12;
      out.push({ ms: lastDayOfMonth(y, m), annual: k === 0 });
    }
  }
  return out.sort((a, b) => a.ms - b.ms);
}

/**
 * The next mandatory periodic report deadline on or after `nowMs`, from the
 * fiscal year end and filer category. A company that filed early has already
 * met it; the deadline is still the latest date the market can learn the
 * period-end position.
 */
export function nextFilingDeadline(cal: FilingCalendar, nowMs: number): FilingDeadline {
  const today = Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate());
  const year = new Date(nowMs).getUTCFullYear();
  for (const p of periodEnds(cal, year - 1, year + 1)) {
    const deadline = rollToBusinessDay(p.ms + (p.annual ? cal.annualDays : cal.quarterlyDays) * DAY);
    if (deadline >= today) {
      return {
        form: p.annual ? cal.annualForm : cal.quarterlyForm,
        periodEnd: new Date(p.ms).toISOString().slice(0, 10),
        deadline: new Date(deadline).toISOString().slice(0, 10),
        daysUntil: Math.round((deadline - today) / DAY),
      };
    }
  }
  throw new Error("no filing deadline found");
}
