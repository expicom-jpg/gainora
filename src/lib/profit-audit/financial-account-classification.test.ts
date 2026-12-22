
import{describe,it,expect}from "vitest";
import{accountNets,classifyFinancialRows}from "./financial-account-classification";
import{analyzeFinancialRows}from "./analysis";
const row=(account:string,amount:number)=>({account,amount,description:"synthetic"});
describe("explicit account classification",()=>{
 it("nets credit notes and refunds against original accounts, excludes balance and totals",()=>{
   const rows=[row("Omsætning",1000),row("Omsætning",-100),row("Løn",-400),row("Løn",50),row("Bank",900),row("Total",-550)];
   const c=new Map([["Omsætning","revenue"],["Løn","expense"],["Bank","ignore"],["Total","ignore"]] as const);
   const mapped=classifyFinancialRows(rows,c);expect(mapped.errors).toEqual([]);expect(mapped.ignored).toBe(2);
   expect(analyzeFinancialRows(mapped.rows)).toMatchObject({revenue:900,costs:350,profit:550});
 });
 it("rejects unclassified and opposite net signs rather than reporting false values",()=>{
   const rows=[row("Salg",-300),row("Løn",20),row("Bank",500)];
   expect(classifyFinancialRows(rows,new Map([["Salg","revenue"],["Løn","expense"]] as const)).errors.length).toBeGreaterThanOrEqual(3);
 });
 it("aggregates integer cents",()=>expect(accountNets([row("A",0.1),row("A",0.2)])[0].amount).toBe(0.3));
});
