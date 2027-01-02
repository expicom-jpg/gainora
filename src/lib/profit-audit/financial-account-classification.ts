
import type {FinancialRow} from "./types";
export type AccountClass="revenue"|"expense"|"ignore";
export type AccountNet={account:string;amount:number;count:number};
/** Group by account before interpreting signs. Use integer cents and fail closed on overflow. */
export function accountNets(rows:FinancialRow[]):AccountNet[]{
 const map=new Map<string,{cents:number;count:number}>();
 for(const row of rows){
   if(!Number.isFinite(row.amount))throw new Error("Ugyldigt beløb");
   const cents=Math.round(row.amount*100),old=map.get(row.account)??{cents:0,count:0};
   const sum=old.cents+cents;
   if(!Number.isSafeInteger(cents)||!Number.isSafeInteger(sum))throw new Error("Beløbene overstiger sikker beregningsgrænse");
   map.set(row.account,{cents:sum,count:old.count+1});
 }
 return [...map].map(([account,v])=>({account,amount:v.cents/100,count:v.count})).sort((a,b)=>a.account.localeCompare(b.account,"da"));
}
/** Ledger entries must be explicitly categorized. Non-P&L accounts and total lines are excluded.
 * Cost/revenue reversals net against their own account, not the opposite category.
 * The existing audit engine accepts positive revenue and negative cost only. Block unusual net signs.
 */
export function classifyFinancialRows(rows:FinancialRow[],classification:ReadonlyMap<string,AccountClass>):{rows:FinancialRow[];errors:string[];ignored:number}{
 const accounts=accountNets(rows),errors:string[]=[],netRows:FinancialRow[]=[];
 let ignored=0,totalAbsoluteCents=0;
 for(const a of accounts){
  const kind=classification.get(a.account);
  if(!kind){errors.push("Klassificér konto: "+a.account);continue;}
  if(kind==="ignore"){ignored+=a.count;continue;}
  if((kind==="revenue"&&a.amount<0)||(kind==="expense"&&a.amount>0)){
   errors.push("Kontrollér nettobeløb/fortegn på "+a.account);continue;
  }
  totalAbsoluteCents+=Math.abs(Math.round(a.amount*100));
  if(!Number.isSafeInteger(totalAbsoluteCents)){errors.push("De samlede beløb overstiger sikker beregningsgrænse");break;}
  // Deliberately aggregate across the chosen whole period. No misleading monthly allocations.
  netRows.push({account:a.account,description:"Nettobeløb for valgt periode",amount:a.amount,transactionDate:null});
 }
 if(!netRows.length)errors.push("Ingen klassificerede driftskonti.");
 return{rows:netRows,errors,ignored};
}

/** Suggestions only. Never treat unknown or ambiguous account names as verified P&L. */
export function suggestAccountClasses(rows:FinancialRow[]):Map<string,AccountClass>{
 const result=new Map<string,AccountClass>();
 for(const {account} of accountNets(rows)){
   const label=account.replace(/^\d+\s*·\s*/,"").toLocaleLowerCase("da-DK").trim();
   if(/^(bankgebyr|bankomkostning|betalingsgebyr|kortgebyr|renteudgift|renteomkostning|gebyr|abonnement|telefon|internet|revision|bogføring|revisor|konsulent|el og varme|elektricitet|vedligeholdelse|rengøring|leasingydelse|kontorartikler|kontorhold|rejseomkostning|transportomkostning|brændstof|pension|feriepenge)/.test(label))result.set(account,"expense");
   else if(/^(bankrente|renteindtægt|renteindtjening|lagerregulering|varelagerregulering)/.test(label))continue;
   else if(/^(bank|kasse|debitor|kreditor|mellemregning|salgsmoms|købsmoms|moms|egenkapital|tilgodehavender|skyldig|likvider|gæld|balance|anlægsaktiver|omsætningsaktiver|aktiver i alt|passiver i alt|varelager$|lagerbeholdning$|akkumulerede afskrivninger|sum\b|total\b|resultat\b)/.test(label))result.set(account,"ignore");
   else if(/^(omsætning|nettoomsætning|salg af|salg$|salgsindtægt|honorarindtægt|serviceindtægt|revenue|sales$)/.test(label))result.set(account,"revenue");
   else if(/^(vareforbrug|varekøb|indkøb|fragt|told\b|løn\b|personale|husleje|arbejdstøj|annoncer|reklame|markedsføring|porto|småanskaffelser|software|forsikring|afskrivning|valutakursdifferencer, import|cost of goods|rent\b|payroll)/.test(label))result.set(account,"expense");
 }
 return result;
}
