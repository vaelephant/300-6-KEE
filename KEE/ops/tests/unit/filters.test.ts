import { describe, expect, it } from "vitest";
import { escapeLike, parseListFilters } from "@/lib/filters";

describe("filters", () => {
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });

  it("rejects unsupported page sizes and inverted dates", () => {
    expect(() => parseListFilters({ pageSize: "10" })).toThrow(/pageSize/);
    expect(() => parseListFilters({ from: "2026-12-10", to: "2026-12-01" })).toThrow(/from/);
  });

  it("rejects invalid sort values", () => {
    expect(() => parseListFilters({ sort: "drop table" })).toThrow(/sort/);
  });

  it("accepts declared filters and keeps declared sort", () => {
    const parsed = parseListFilters({
      from: "2026-12-01",
      to: "2026-12-25",
      page: "2",
      pageSize: "25",
      q: "acme",
      sort: "createdAt",
      order: "desc",
    });
    expect(parsed.page).toBe(2);
    expect(parsed.q).toBe("acme");
  });
});
