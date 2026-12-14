import type{FinancialRow}from "./types";
import {parseRecords} from "./invoice-csv-preview";
export type FinancialCsvTable={headers:string[]; records:{line:number;cells:string[]}[];delimiter:","|";"};
export type FinancialCsvMapping={account:number;amount:number;description:number;date:number;sign:"revenue-positive"|"revenue-negative";decimal:"comma"|"dot"};
const MAX_BYTES=3_000_000,MAX_ROWS=10000;
export function readFinancialCsv(text:string):FinancialCsvTable{
  if(new TextEncoder().encode(text).length>MAX_BYTES)throw new Error("Filen er for stor (maks. 3 MB).");
  const source=text.replace(/^\uFEFF/,"");
  const options:FinancialCsvTable[]=[];
  for(const delimiter of [",",";"] as const){
    try{const records=parseRecords(source,delimiter);const header=records.shift()?.cells.map(v=>v.trim());
      if(!header||header.length<2||header.length>100||header.some(h=>!h||h.length>160)||records.length>MAX_ROWS||!records.length)continue;
      if(records.some(r=>r.cells.length!==header.length))continue;
      options.push({headers:header,records,delimiter});}catch{}
  }
  if(options.length!==1)throw new Error("CSV-formatet kunne ikke entydigt læses. Brug komma eller semikolon, kolonneoverskrifter og samme antal felter på hver linje (maks. 10.000 rækker).");
  return options[0];
}
const normalize=(x:string)=>x.toLowerCase().trim().replace(/[ _-]/g,"");
export function suggestFinancialMapping(table:FinancialCsvTable):FinancialCsvMapping{
 const get=(aliases:string[])=>{const found=table.headers.map(normalize).map((h,i)=>aliases.includes(h)?i:-1).filter(i=>i>=0);return found.length===1?found[0]:-1;};
 return {account:get(["account","accountname","kontonavn","kontotekst","konto","kontoplan"]),amount:get(["amount","beløb","beloeb","nettobeløb","netto","amountdkk"]),description:get(["description","tekst","beskrivelse","posteringstekst"]),date:get(["transactiondate","date","dato","bogføringsdato","bogfoeringsdato"]),sign:"revenue-positive",decimal:table.delimiter===";"?"comma":"dot"};
}
function dateValue(raw:string):string|null{
 const value=raw.trim();if(!value)return null;
 const m=/^(\d{2})[-/.](\d{2})[-/.](\d{4})$/.exec(value);
 const iso=m?m[3]+"-"+m[2]+"-"+m[1]:value;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))throw new Error("Ugyldig dato");
 const d=new Date(iso+"T00:00:00Z");
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==iso)throw new Error("Ugyldig dato");
 return iso;
}
export function mapFinancialCsv(table:FinancialCsvTable,mapping:FinancialCsvMapping):{rows:FinancialRow[];errors:{line:number;message:string}[]}{
 const indexes=[mapping.account,mapping.amount,mapping.description,mapping.date].filter(i=>i!==-1);
 if(mapping.account<0||mapping.amount<0||indexes.some(i=>!Number.isInteger(i)||i<0||i>=table.headers.length)||new Set(indexes).size!==indexes.length)
  return{rows:[],errors:[{line:1,message:"Vælg forskellige kolonner for kontonavn og beløb; øvrige er valgfrie."}]};
 const rows:FinancialRow[]=[],errors:{line:number;message:string}[]=[];
 for(const {line,cells} of table.records){
   const account=cells[mapping.account].trim(),raw=cells[mapping.amount].trim();
   const isNumber=mapping.decimal==="comma"?/^[+-]?\d+(?:,\d{1,2})?$/.test(raw):/^[+-]?\d+(?:\.\d{1,2})?$/.test(raw);
   const n=Number(mapping.decimal==="comma"?raw.replace(",","."):raw);
   if(!account||account.length>200||!isNumber||!Number.isFinite(n)||Math.abs(n)>1e12){
     errors.push({line,message:"Kontonavn eller beløb er ugyldigt. Brug tal uden tusindtalsseparator."});continue;
   }
   try{const transactionDate=mapping.date>=0?dateValue(cells[mapping.date]):null;
      const description=mapping.description>=0?cells[mapping.description].trim().slice(0,500):"";
      rows.push({account,description,amount:mapping.sign==="revenue-negative"?-n:n,transactionDate});
   }catch{errors.push({line,message:"Ugyldig dato. Brug ÅÅÅÅ-MM-DD eller DD-MM-ÅÅÅÅ."});}
 }
 return{rows,errors};
}
