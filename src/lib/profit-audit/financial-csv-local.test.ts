import{describe,it,expect}from"vitest";
import{readFinancialCsv,suggestFinancialMapping,mapFinancialCsv}from "./financial-csv-local";
import{runProfitAudit}from "./engine";
describe("local finance CSV",()=>{
 it("reads Danish semicolon CSV and analyses signed P&L rows",()=>{
  const t=readFinancialCsv("Kontonavn;Beløb;Dato\nSalg;1000,00;01-12-2026\nLøn;-400,00;02-12-2026");
  const m=suggestFinancialMapping(t),p=mapFinancialCsv(t,m);
  expect(p.errors).toEqual([]);expect(p.rows.map(r=>r.amount)).toEqual([1000,-400]);expect(p.rows[0].transactionDate).toBe("2026-12-01");
  expect(runProfitAudit(p.rows).some(f=>f.findingType==="people_capacity")).toBe(true);
 });
 it("supports explicit reverse sign mapping and quoted comma CSV",()=>{
  const t=readFinancialCsv('account,amount,description\n"Salg, test",-100.50,"test"\nLøn,20.00,test');
  const p=mapFinancialCsv(t,{...suggestFinancialMapping(t),sign:"revenue-negative"});
  expect(p.rows.map(r=>r.amount)).toEqual([100.5,-20]);
 });
 it("rejects ambiguous mapping and malformed values",()=>{
  const t=readFinancialCsv("konto;beløb;dato\nSalg;1.000,50;2026-02-30");
  expect(mapFinancialCsv(t,suggestFinancialMapping(t)).errors.length).toBe(1);
  expect(mapFinancialCsv(t,{...suggestFinancialMapping(t),account:1,amount:1}).rows).toEqual([]);
  expect(()=>readFinancialCsv("a;b\nx;y;z")).toThrow();
 });
});
