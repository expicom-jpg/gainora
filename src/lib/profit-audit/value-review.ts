
import type { FinancialRow } from "./types";
import { accountNets, classifyFinancialRows, type AccountClass } from "./financial-account-classification";

type Category = "procurement"|"marketing"|"fees"|"assets"|"staff"|"fixed"|"other";
const rules: {id:Category;title:string;pattern:RegExp;action:string;evidence:string}[] = [
 {id:"assets",title:"Anskaffelser og investeringer",pattern:/^(småanskaffelser|afskrivning|arbejdstøj|inventar|udstyr)/,action:"Skeln mellem engangsanskaffelser, afskrivninger og tilbagevendende behov. Undersøg levetid, alternativer og indkøbsplan.",evidence:"Fakturaer, aktivliste og forventede fremtidige anskaffelser. Undgå at behandle engangskøb som løbende besparelser."},
 {id:"marketing",title:"Markedsføring og salg",pattern:/^(annoncer|reklame|markedsføring|marketing)/,action:"Sammenhold kampagner med leads, salg og bruttofortjeneste. Prioritér de kanaler, der giver dokumenteret værdi.",evidence:"Kampagneudgifter, leads, konverteringer og dækningsbidrag pr. kanal."},
 {id:"procurement",title:"Vareforbrug og samlet indkøbspris",pattern:/^(vareforbrug|varekøb|indkøb|råvare|fragt|told|valutakursdifferencer, import|cost of goods)/,action:"Sammenlign indkøbspriser, mængder, fragt, told og aftaler for sammenlignelige varer.",evidence:"Fakturalinjer, enhedspriser, mængder, leverandøraftaler og leveringsvilkår."},
 {id:"fees",title:"Gebyrer, porto og betalinger",pattern:/^(porto|bankgebyr|bankomkostning|betalingsgebyr|kortgebyr|gebyr)/,action:"Opdel udgiften i gebyrtyper og kontrollér aftaler, priser og eventuelle dobbeltbetalinger.",evidence:"Gebyrspecifikationer, betalingsaftaler, fakturaer og transaktionsmængder."},
 {id:"staff",title:"Løn og kapacitet",pattern:/^(løn|personale|pension|feriepenge|payroll)/,action:"Sammenhold arbejdstimer, aktivitet og omsætning. Undersøg planlægning og produktivitet, ikke automatisk bemandingsreduktion.",evidence:"Timer, bemandingsplan, aktivitet, lønomkostninger og sammenlignelige perioder."},
 {id:"fixed",title:"Faste og tilbagevendende omkostninger",pattern:/^(husleje|abonnement|software|telefon|internet|forsikring|leasing|rent|vedligeholdelse|rengøring)/,action:"Kontrollér abonnementer, kontrakter, faktisk brug, bindinger og sammenlignelige alternativer.",evidence:"Kontrakter, fornyelsesdatoer, fakturaer og brug."},
 {id:"other",title:"Øvrige omkostninger",pattern:/.*/,action:"Identificér de største poster, formål og tilbagevendende aftaler. Find først årsagen, før der foreslås ændringer.",evidence:"Underliggende bilag og periodens aktivitetsniveau."}
];
const cents=(v:number)=>Math.round(v*100);
const pct=(amount:number,total:number)=>total>0?Math.round(amount/total*1000)/10:null;
export type Opportunity = { id:Category;title:string;cost:number;share:number|null;accounts:{account:string;cost:number;count:number}[];action:string;evidence:string;postingCount:number };
/** Deterministic, local decision support. Cost groups are mutually exclusive.
 * Monthly P&L uses the account's class, not the individual posting's sign;
 * refunds therefore reduce expense rather than creating revenue.
 */
export function buildValueReview(rows:FinancialRow[],classes:ReadonlyMap<string,AccountClass>){
 const checked=classifyFinancialRows(rows,classes);if(checked.errors.length)throw new Error("Uafklarede finansposter.");
 const nets=accountNets(rows);
 const groups=new Map<Category,Opportunity>();
 let revenueCents=0,costCents=0;
 for(const a of nets){
  const kind=classes.get(a.account);
  if(kind==="revenue"){revenueCents+=cents(a.amount);continue;}
  if(kind!=="expense"||a.amount===0)continue;
  const cost=-cents(a.amount);costCents+=cost;
  const label=a.account.replace(/^\d+\s*·\s*/,"").toLocaleLowerCase("da-DK");
  const rule=rules.find(r=>r.pattern.test(label))!;
  const item:Opportunity=groups.get(rule.id)??{id:rule.id,title:rule.title,cost:0,share:null,accounts:[],action:rule.action,evidence:rule.evidence,postingCount:0};
  item.cost+=cost;item.accounts.push({account:a.account,cost:cost/100,count:a.count});item.postingCount+=a.count;groups.set(rule.id,item);
 }
 const opportunities=[...groups.values()].map(g=>({...g,share:pct(g.cost,costCents),cost:g.cost/100,accounts:g.accounts.sort((a,b)=>b.cost-a.cost)})).sort((a,b)=>b.cost-a.cost);
 const included=rows.filter(r=>classes.get(r.account)==="revenue"||classes.get(r.account)==="expense");
 let allDated=included.length>0&&included.every(r=>!!r.transactionDate&&/^\d{4}-\d{2}-\d{2}$/.test(r.transactionDate));
 const dates=allDated?included.map(r=>r.transactionDate!).sort():[];
 const byMonth=new Map<string,{revenue:number;costs:number}>();
 if(allDated)for(const row of included){
  const month=row.transactionDate!.slice(0,7);const m=byMonth.get(month)??{revenue:0,costs:0};
  if(classes.get(row.account)==="revenue")m.revenue+=cents(row.amount);else m.costs-=cents(row.amount);
  if(!Number.isSafeInteger(m.revenue)||!Number.isSafeInteger(m.costs)||!Number.isSafeInteger(m.revenue-m.costs)){allDated=false;byMonth.clear();break;}
  byMonth.set(month,m);
 }
 const months=[...byMonth].sort(([a],[b])=>a.localeCompare(b)).map(([month,m])=>({month,revenue:m.revenue/100,costs:m.costs/100,profit:(m.revenue-m.costs)/100}));
 return {revenue:revenueCents/100,costs:costCents/100,profit:(revenueCents-costCents)/100,margin:pct(revenueCents-costCents,revenueCents),breakEvenGap:Math.max(0,costCents-revenueCents)/100,opportunities,months,period:allDated&&dates.length?{start:dates[0],end:dates[dates.length-1]}:null,includedCount:included.length,ignoredCount:checked.ignored};
}
/** Illustrative improvement on an explicitly selected group's observed costs, never annualized. */
export function valueScenario(base:number,percent:number,profit:number){
 if(!Number.isFinite(base)||base<0||!Number.isFinite(percent)||percent<0||percent>100||!Number.isFinite(profit))throw new Error("Ugyldigt scenarie");
 const improvement=Math.round(cents(base)*(percent/100));
 return {improvement:improvement/100,result:(cents(profit)+improvement)/100};
}
