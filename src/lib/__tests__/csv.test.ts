import { describe, expect, it } from "vitest";

import { serializeCsv } from "@/lib/csv";

describe("RFC-4180 safe CSV serializer", () => {
  it("escapes quotes, commas, and embedded newlines cleanly", () => {
    const csv = serializeCsv(["Name", "Notes"], [['Acme, "Pvt" Ltd', "Line 1\nLine 2"]]);
    expect(csv).toBe('Name,Notes\r\n"Acme, ""Pvt"" Ltd","Line 1\nLine 2"\r\n');
  });

  it("neutralizes spreadsheet formula injection prefixes", () => {
    const csv = serializeCsv(
      ["Formula", "Plus", "MinusText", "AtSign", "LeadingSpace"],
      [['=HYPERLINK("http://evil")', "+cmd|'/C calc'!A0", "-2+3", "@SUM(1+1)", "  =1+1"]],
    );
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain("'+cmd|'/C calc'!A0");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("'@SUM(1+1)");
    expect(csv).toContain("'  =1+1");
  });

  it("preserves negative numeric amounts when marked numeric", () => {
    const csv = serializeCsv(
      ["Doc", "Taxable", "Note"],
      [
        ["CN/26-27/0001", { value: "-150.0000", numeric: true }, "Credit note"],
        ["CN/26-27/0002", -25.5, "Number literal"],
      ],
    );
    expect(csv).toBe(
      "Doc,Taxable,Note\r\nCN/26-27/0001,-150.0000,Credit note\r\nCN/26-27/0002,-25.5,Number literal\r\n",
    );
  });

  it("supports optional UTF-8 BOM for Windows Excel", () => {
    const csv = serializeCsv(["Col"], [["Val"]], { includeBom: true });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe("\uFEFFCol\r\nVal\r\n");
  });
});
