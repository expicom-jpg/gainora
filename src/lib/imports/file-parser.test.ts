import { describe, expect, it } from "vitest";
import { parseCsv, parseImportFile } from "./file-parser";

describe("CSV parser", () => {
  it("parses quoted commas and escaped quotes", () => {
    const rows = parseCsv(
      'Dato,Konto,Beskrivelse,Beløb\n2026-01-01,1000,"Salg, butik","1250"\n2026-01-02,2000,"Kunde ""A""","-50"'
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]["Beskrivelse"]).toBe("Salg, butik");
    expect(rows[1]["Beskrivelse"]).toBe('Kunde "A"');
  });
});

describe("pilot file format gate", () => {
  it("retains CSV parsing", async () => {
    const file = new File(["Konto,Beløb\n1000,42"], "demo.csv", { type: "text/csv" });
    await expect(parseImportFile(file)).resolves.toEqual([{ Konto: "1000", "Beløb": "42" }]);
  });
  it("rejects XLSX before attempting to parse archive contents", async () => {
    const file = new File(["not a ZIP"], "demo.xlsx");
    await expect(parseImportFile(file)).rejects.toThrow("XLSX_IMPORT_DISABLED");
  });
  it("rejects unsupported formats", async () => {
    await expect(parseImportFile(new File(["x"], "demo.zip"))).rejects.toThrow("UNSUPPORTED_FILE_TYPE");
  });
});
