import{describe,it,expect}from"vitest";
import{readFinancialCsv,detectFinancialCsv,suggestFinancialMapping,mapFinancialCsv,prepareFinancialCsv}from "./financial-csv-local";
import{runProfitAudit}from "./engine";
import{classifyFinancialRows,suggestAccountClasses}from "./financial-account-classification";
import{analyzeFinancialRows}from "./analysis";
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
 it("recognizes journal export, uses account name plus account code, reverses credit signs and excludes balance",()=>{
  const t=readFinancialCsv("Konto;Kontonavn;Dato;Bilag;Bilagstype;Tekst;Momstype;Beløb;Saldo\n1000;Salg af varer;01-01-2026;1;Faktura;Demo;;-1000,00;-1000,00\n2000;Vareforbrug;01-01-2026;2;Køb;Demo;;300,00;300,00\n2000;Vareforbrug;01-01-2026;3;Kreditnota;Demo;;-50,00;250,00\n55000;Bank;01-01-2026;3;Betaling;Demo;;750,00;750,00");
  expect(detectFinancialCsv(t)).toBe("journal");const m=suggestFinancialMapping(t);expect(m.account).toBe(1);expect(m.accountCode).toBe(0);expect(m.amount).toBe(7);expect(m.sign).toBe("revenue-negative");
  const mapped=mapFinancialCsv(t,m);expect(mapped.errors).toEqual([]);const c=classifyFinancialRows(mapped.rows,suggestAccountClasses(mapped.rows));expect(c.errors).toEqual([]);expect(c.ignored).toBe(1);expect(analyzeFinancialRows(c.rows)).toMatchObject({revenue:1000,costs:250,profit:750});
 });
 it("recognizes separate debit credit columns and grouped decimals",()=>{
  const t=readFinancialCsv("Konto;Debet;Kredit\nSalg;;1.234,56\nLøn;200,00;");expect(detectFinancialCsv(t)).toBe("debit-credit");expect(mapFinancialCsv(t,suggestFinancialMapping(t)).rows.map(r=>r.amount)).toEqual([1234.56,-200]);
 });
 it("does not treat invoices or balances as postings",()=>{
  expect(detectFinancialCsv(readFinancialCsv("invoiceId,quantity,unitPrice\na,2,3"))).toBe("invoice");
  expect(detectFinancialCsv(readFinancialCsv("Konto;Saldo\n1000;10"))).toBe("balance");
 });
 it("rejects ambiguous mapping and malformed values",()=>{
  const t=readFinancialCsv("konto;beløb;dato\nSalg;1.000,50;2026-02-30");
  expect(mapFinancialCsv(t,suggestFinancialMapping(t)).errors.length).toBe(1);
  expect(mapFinancialCsv(t,{...suggestFinancialMapping(t),account:1,amount:1}).rows).toEqual([]);
  expect(()=>readFinancialCsv("a;b\nx;y;z")).toThrow();
 });
});

describe("automatic finance setup",()=>{
 it("automatically processes a recognized booking journal without reviewing entries",()=>{
  const t=readFinancialCsv("Konto;Kontonavn;Dato;Bilag;Beløb\n1000;Salg af varer;2026-01-01;1;-1000.00\n2000;Vareforbrug;2026-01-01;2;200.00\n2100;Bankgebyrer;2026-01-01;2;10.00\n55000;Bank;2026-01-01;3;790.00");
  const setup=prepareFinancialCsv(t);expect(setup.requiresReview).toBe(false);expect(setup.mapping.decimal).toBe("dot");
  const p=mapFinancialCsv(t,setup.mapping);expect(p.errors).toEqual([]);
  const c=classifyFinancialRows(p.rows,suggestAccountClasses(p.rows));expect(c.errors).toEqual([]);expect(c.ignored).toBe(1);expect(analyzeFinancialRows(c.rows)).toMatchObject({revenue:1000,costs:210,profit:790});
 });
 it("does not automatically accept ambiguous formats or classify unknown account names",()=>{
  const t=readFinancialCsv("Konto;Beløb\nSalg;1000\nX999;-100");
  const setup=prepareFinancialCsv(t);expect(setup.requiresReview).toBe(true);
  const p=mapFinancialCsv(t,setup.mapping);const classes=suggestAccountClasses(p.rows);
  expect(classes.has("X999")).toBe(false);expect(classifyFinancialRows(p.rows,classes).errors).toContain("Klassificér konto: X999");
  expect(prepareFinancialCsv(readFinancialCsv("Konto;Saldo\nBank;100")).requiresReview).toBe(true);
 });
});
