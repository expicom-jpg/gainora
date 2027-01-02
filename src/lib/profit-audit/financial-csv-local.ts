import type{FinancialRow}from "./types";
import {parseRecords} from "./invoice-csv-preview";
export type FinancialCsvTable={headers:string[]; records:{line:number;cells:string[]}[];delimiter:","|";"};
export type FinancialCsvMapping={account:number;accountCode?:number;amount:number;debit?:number;credit?:number;mode?:"signed"|"debit-credit";description:number;date:number;sign:"revenue-positive"|"revenue-negative";decimal:"comma"|"dot"};
export type CsvFormat="journal"|"debit-credit"|"invoice"|"balance"|"financial"|"unknown";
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
function find(table:FinancialCsvTable,aliases:string[]):number{
 for(const alias of aliases){const hits=table.headers.map(normalize).map((h,i)=>h===alias?i:-1).filter(i=>i>=0);if(hits.length===1)return hits[0];if(hits.length>1)return -1;}
 return -1;
}
export function detectFinancialCsv(table:FinancialCsvTable):CsvFormat{
 const h=new Set(table.headers.map(normalize)),has=(names:string[])=>names.some(n=>h.has(n));
 const account=has(["konto","kontonr","kontonavn","account","accountname","accountnumber","kontonummer"]);
 const amount=has(["beløb","beloeb","amount","nettobeløb","netto","amountdkk"]);
 if(has(["invoiceid","fakturanr","fakturanummer","invoice number","invoicenumber"])&&has(["quantity","antal"])&&has(["unitprice","enhedspris"]))return "invoice";
 if(account&&has(["saldo","balance","slutsaldo"])&&!has(["bilag","voucher","voucherid"]))return "balance";
 if(account&&has(["debet","debit"])&&has(["kredit","credit"]))return "debit-credit";
 if(account&&amount&&has(["bilag","bilagstype","voucher","voucherid","journalreference"])&&has(["dato","date","transactiondate","bogføringsdato"]))return "journal";
 if(account&&amount)return "financial";
 return "unknown";
}
export function suggestFinancialMapping(table:FinancialCsvTable):FinancialCsvMapping{
 const format=detectFinancialCsv(table);
 const label=find(table,["kontonavn","accountname","kontotekst","kontobeskrivelse","accountdescription","account","konto","kontoplan"]);
 const code=find(table,["kontonummer","kontonr","accountnumber","accountno","konto"]);
 return {account:label,accountCode:code===label?-1:code,amount:find(table,["beløb","beloeb","amount","nettobeløb","netto","amountdkk"]),
   debit:find(table,["debet","debit"]),credit:find(table,["kredit","credit"]),mode:format==="debit-credit"?"debit-credit":"signed",
   description:find(table,["description","tekst","beskrivelse","posteringstekst"]),date:find(table,["transactiondate","date","dato","bogføringsdato","bogfoeringsdato"]),
   sign:format==="journal"||format==="debit-credit"?"revenue-negative":"revenue-positive",decimal:table.delimiter===";"?"comma":"dot"};
}
function parseAmount(s:string,decimal:"comma"|"dot",allowBlank=false):number{
 const value=s.trim();if(!value&&allowBlank)return 0;
 // Thousand-grouping is accepted only when it matches the explicitly selected convention.
 const re=decimal==="comma"?/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/:/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;
 if(!re.test(value))return NaN;
 return Number(decimal==="comma"?value.replaceAll(".","").replace(",","."):value.replaceAll(",",""));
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
 const debitMode=mapping.mode==="debit-credit",debit=mapping.debit??-1,credit=mapping.credit??-1,code=mapping.accountCode??-1;
 const indexes=[mapping.account,code,...(debitMode?[debit,credit]:[mapping.amount]),mapping.description,mapping.date].filter(i=>i!==-1);
 if(mapping.account<0||(debitMode?(debit<0||credit<0):mapping.amount<0)||indexes.some(i=>!Number.isInteger(i)||i<0||i>=table.headers.length)||new Set(indexes).size!==indexes.length)
  return{rows:[],errors:[{line:1,message:"Vælg forskellige kolonner for konto og beløb (eller debet/kredit); øvrige er valgfrie."}]};
 const rows:FinancialRow[]=[],errors:{line:number;message:string}[]=[];
 for(const {line,cells} of table.records){
   const label=cells[mapping.account].trim(),number=code>=0?cells[code].trim():"";
   const account=number?number+" · "+label:label;
   let n:number;
   if(debitMode){
      const d=parseAmount(cells[debit],mapping.decimal,true),c=parseAmount(cells[credit],mapping.decimal,true);
      if(!Number.isFinite(d)||!Number.isFinite(c)||d<0||c<0||(d>0&&c>0)){errors.push({line,message:"Ugyldig debet/kredit: én ikke-negativ beløbskolonne pr. postering."});continue;}
      n=d-c;
   } else n=parseAmount(cells[mapping.amount],mapping.decimal);
   if(!label||account.length>200||!Number.isFinite(n)||Math.abs(n)>1e12){errors.push({line,message:"Kontonavn eller beløb er ugyldigt. Kontrollér decimaltegn og tusindtalsformat."});continue;}
   try{const transactionDate=mapping.date>=0?dateValue(cells[mapping.date]):null;
      const description=mapping.description>=0?cells[mapping.description].trim().slice(0,500):"";
      rows.push({account,description,amount:mapping.sign==="revenue-negative"?-n:n,transactionDate});
   }catch{errors.push({line,message:"Ugyldig dato. Brug ÅÅÅÅ-MM-DD eller DD-MM-ÅÅÅÅ."});}
 }
 return{rows,errors};
}

/** Automatic setup for recognizable booking exports. Unknown formats and balance
 * snapshots still require a single explicit format/period confirmation. */
export function prepareFinancialCsv(table:FinancialCsvTable){
 const format=detectFinancialCsv(table);
 let mapping=suggestFinancialMapping(table);
 if(format!=="invoice"){
   const first=mapFinancialCsv(table,mapping);
   if(first.errors.length){
     const alternative:FinancialCsvMapping={...mapping,decimal:mapping.decimal==="comma"?"dot":"comma"};
     if(!mapFinancialCsv(table,alternative).errors.length)mapping=alternative;
   }
 }
 return {mapping,requiresReview:format!=="journal"&&format!=="debit-credit"};
}
