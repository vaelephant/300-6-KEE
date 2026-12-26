import { describe, expect, it } from "vitest";
import { csvEscape, toCsv } from "@/lib/csv";

describe("CSV export", () => {
  it("writes UTF-8 BOM and RFC-style escaping", () => {
    const csv = toCsv(["name", "note"], [["示例", '含"引号"']]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"含""引号"""');
  });

  it("neutralizes formula injection", () => {
    expect(csvEscape("=CMD()")).toBe("'=CMD()");
    expect(csvEscape("+1+1")).toBe("'+1+1");
    expect(csvEscape("-2")).toBe("'-2");
    expect(csvEscape("@SUM(A1)")).toBe("'@SUM(A1)");
  });
});
