import{describe,it,expect}from"vitest";
import{buildValueReview,valueScenario}from"./value-review";
import{suggestAccountClasses}from"./financial-account-classification";
const row=(account:string,amount:number,transactionDate:string|null)=>({account,amount,transactionDate,description:"synthetic"});
describe("local value review",()=>{
 it("prioritizes exclusive evidence-backed cost groups and nets corrections in their original class",()=>{
  const rows=[row("Salg",1000,"2026-01-01"),row("Salg",-100,"2026-02-01"),row("Vareforbrug",-500,"2026-01-03"),row("Vareforbrug",50,"2026-02-02"),row("Fragt",-50,"2026-01-03"),row("Annoncer",-300,"2026-02-04"),row("Bank",1000,"2026-03-01")];
  const review=buildValueReview(rows,suggestAccountClasses(rows));
  expect(review).toMatchObject({revenue:900,costs:800,profit:100,includedCount:6,ignoredCount:1,breakEvenGap:0,period:{start:"2026-01-01",end:"2026-02-04"}});
  expect(review.opportunities.map(o=>[o.id,o.cost,o.postingCount])).toEqual([["procurement",500,3],["marketing",300,1]]);
  expect(review.months).toEqual([{month:"2026-01",revenue:1000,costs:550,profit:450},{month:"2026-02",revenue:-100,costs:250,profit:-350}]);
  expect(review.opportunities.reduce((sum,o)=>sum+o.cost,0)).toBe(review.costs);
  expect(valueScenario(500,5,100)).toEqual({improvement:25,result:125});
 });
 it("does not invent a month or classify an unresolved account",()=>{
  const rows=[row("Salg",20,"2026-01-01"),row("Porto",-30,null)];
  const review=buildValueReview(rows,suggestAccountClasses(rows));
  expect(review).toMatchObject({months:[],period:null,profit:-10,breakEvenGap:10});
  expect(()=>buildValueReview([...rows,row("Ukendt",-10,null)],suggestAccountClasses(rows))).toThrow();
  expect(()=>valueScenario(100,105,20)).toThrow();
 });
});