import { describe, expect, it } from "vitest";
import {
  defaultRange,
  eventWindow,
  fillCalendar,
  isRangeTooLong,
  previousComparableRange,
  shanghaiDay,
} from "@/lib/dates";

describe("Shanghai calendar", () => {
  it("maps UTC instants to Shanghai natural days", () => {
    expect(shanghaiDay(new Date("2026-11-30T15:59:59.000Z"))).toBe("2026-11-30");
    expect(shanghaiDay(new Date("2026-11-30T16:00:00.000Z"))).toBe("2026-12-01");
    expect(shanghaiDay(new Date("2026-12-25T15:59:59.000Z"))).toBe("2026-12-25");
    expect(shanghaiDay(new Date("2026-12-25T16:00:00.000Z"))).toBe("2026-12-26");
  });

  it("builds a half-open event window for inclusive dates", () => {
    const window = eventWindow("2026-12-01", "2026-12-25");
    expect(window.startIso).toBe("2026-12-01T00:00:00+08:00");
    expect(window.endIso).toBe("2026-12-26T00:00:00+08:00");
  });

  it("defaults to the last 30 Shanghai days including today", () => {
    const range = defaultRange(new Date("2026-12-26T01:00:00+08:00"));
    expect(range).toEqual({ from: "2026-11-27", to: "2026-12-26" });
  });

  it("rejects ranges longer than 366 days", () => {
    expect(isRangeTooLong("2026-01-01", "2027-01-02")).toBe(true);
    expect(isRangeTooLong("2026-01-01", "2027-01-01")).toBe(false);
  });

  it("fills missing calendar days with zeros inside coverage", () => {
    const filled = fillCalendar(
      "2026-12-01",
      "2026-12-03",
      "day",
      [{ bucket: "2026-12-02", searches: "4" }],
      "2026-11-01",
    );
    expect(filled).toEqual([
      { bucket: "2026-12-01", searches: "0", coverage: "zero" },
      { bucket: "2026-12-02", searches: "4", coverage: "value" },
      { bucket: "2026-12-03", searches: "0", coverage: "zero" },
    ]);
  });

  it("keeps null before the observed coverage start", () => {
    const filled = fillCalendar(
      "2026-11-29",
      "2026-12-01",
      "day",
      [{ bucket: "2026-12-01", searches: "1" }],
      "2026-12-01",
    );
    expect(filled[0]).toEqual({ bucket: "2026-11-29", searches: null, coverage: "none" });
    expect(filled[1]).toEqual({ bucket: "2026-11-30", searches: null, coverage: "none" });
    expect(filled[2]).toEqual({ bucket: "2026-12-01", searches: "1", coverage: "value" });
  });

  it("compares only equal-length completed ranges", () => {
    const prev = previousComparableRange("2026-12-01", "2026-12-25", new Date("2026-12-26T09:00:00+08:00"));
    expect(prev).toEqual({ from: "2026-11-06", to: "2026-11-30" });
    expect(previousComparableRange("2026-12-01", "2026-12-26", new Date("2026-12-26T09:00:00+08:00"))).toBeNull();
  });
});
