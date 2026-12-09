import { describe, expect, it } from "vitest";
import { nextFilingDeadline } from "../src/filings.ts";
import { company } from "./helpers.ts";

const DEC_9 = Date.parse("2026-12-09T01:00:00Z");

describe("nextFilingDeadline", () => {
  it("Forward (FY Sep 30, non-accelerated): 10-K due Dec 29", () => {
    expect(nextFilingDeadline(company("forward").filingCalendar!, DEC_9)).toEqual({ form: "10-K", periodEnd: "2026-09-30", deadline: "2026-12-29", daysUntil: 20 });
  });

  it("DFDV (FY Dec 31): next is the 10-K for 2026", () => {
    expect(nextFilingDeadline(company("defi-development").filingCalendar!, DEC_9)).toMatchObject({ form: "10-K", periodEnd: "2026-12-31", deadline: "2027-03-31", daysUntil: 112 });
  });

  it("Upexi (FY Jun 30): 10-Q for the Dec quarter, weekend deadline rolls to Monday", () => {
    // Dec 31 + 45 days = Sun Feb 14 2027 -> Mon Feb 15.
    expect(nextFilingDeadline(company("upexi").filingCalendar!, DEC_9)).toMatchObject({ form: "10-Q", periodEnd: "2026-12-31", deadline: "2027-02-15", daysUntil: 68 });
  });

  it("SOL Strategies: annual statements due Dec 29, as the company states", () => {
    expect(nextFilingDeadline(company("sol-strategies").filingCalendar!, DEC_9)).toMatchObject({ periodEnd: "2026-09-30", deadline: "2026-12-29" });
  });

  it("counts a deadline that falls today as 0 days", () => {
    expect(nextFilingDeadline(company("forward").filingCalendar!, Date.parse("2026-12-29T23:00:00Z")).daysUntil).toBe(0);
    expect(nextFilingDeadline(company("forward").filingCalendar!, Date.parse("2026-12-30T00:00:00Z"))).toMatchObject({ form: "10-Q", periodEnd: "2026-12-31" });
  });
});
