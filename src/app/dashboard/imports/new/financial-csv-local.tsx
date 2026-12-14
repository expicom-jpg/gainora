"use client";
import {useState} from "react";
import {readFinancialCsv,detectFinancialCsv,suggestFinancialMapping,mapFinancialCsv,type FinancialCsvTable,type FinancialCsvMapping} from "@/lib/profit-audit/financial-csv-local";
import {analyzeFinancialRows,type AuditDetail} from "@/lib/profit-audit/analysis";
import {runProfitAudit} from "@/lib/profit-audit/engine";
import type{AuditFinding}from "@/lib/profit-audit/types";
import{accountNets,classifyFinancialRows,suggestAccountClasses,type AccountClass}from "@/lib/profit-audit/financial-account-classification";
export default function FinancialCsvLocal(){
 const [table,setTable]=useState<FinancialCsvTable|null>(null),[mapping,setMapping]=useState<FinancialCsvMapping|null>(null),[accepted,setAccepted]=useState(false),[error,setError]=useState(""),[findings,setFindings]=useState<AuditFinding[]>([]),[detail,setDetail]=useState<AuditDetail|null>(null),[reading,setReading]=useState(false);
 const [classification,setClassification]=useState<Map<string,AccountClass>>(new Map());
 const format=table?detectFinancialCsv(table):null;
 const mapped=table&&mapping&&format!=="invoice"?mapFinancialCsv(table,mapping):null;
 let accounts:ReturnType<typeof accountNets>=[],classified:ReturnType<typeof classifyFinancialRows>|null=null,classificationError="";
 if(mapped&&!mapped.errors.length){try{accounts=accountNets(mapped.rows);classified=classifyFinancialRows(mapped.rows,classification);}catch{classificationError="Beløbene kan ikke beregnes sikkert. Kontrollér fil og enheder.";}}
 const money=(n:number)=>n.toLocaleString("da-DK",{style:"currency",currency:"DKK"});
 function clearAnalysis(){setFindings([]);setDetail(null);}
 async function read(file?:File){
  setTable(null);setMapping(null);setClassification(new Map());setAccepted(false);setError("");clearAnalysis();if(!file)return;
  if(file.size>3_000_000){setError("Filen er for stor (maks. 3 MB).");return;}
  setReading(true);try{const t=readFinancialCsv(await file.text());const m=suggestFinancialMapping(t);setTable(t);setMapping(m);if(detectFinancialCsv(t)!=="invoice"){const preview=mapFinancialCsv(t,m);if(!preview.errors.length)setClassification(suggestAccountClasses(preview.rows));}}catch(e){setError(e instanceof Error?e.message:"CSV-filen kunne ikke læses.");}finally{setReading(false);}
 }
 function update<K extends keyof FinancialCsvMapping>(key:K,value:FinancialCsvMapping[K]){if(mapping){const next={...mapping,[key]:value};setMapping(next);if(table){const p=mapFinancialCsv(table,next);setClassification(p.errors.length?new Map():suggestAccountClasses(p.rows));}}setAccepted(false);clearAnalysis();}
 function run(){if(!accepted||!classified||classified.errors.length||!classified.rows.length)return;setDetail(analyzeFinancialRows(classified.rows));setFindings(runProfitAudit(classified.rows));}
 const column=(key:"account"|"accountCode"|"amount"|"debit"|"credit"|"description"|"date",title:string)=><label className="field">{title}<select value={mapping?.[key]??-1} onChange={e=>update(key,Number(e.target.value))}><option value={-1}>{key==="account"||key==="amount"?"Vælg kolonne":"Ingen"}</option>{table?.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>;
 return <section className="card" style={{marginTop:18}} id="financial-csv">
   <h2>Økonomisk import · CSV lokalt</h2><p className="muted">Vælg en syntetisk eller anonymiseret CSV med driftskonti og beløb i DKK. Filen og resultaterne behandles kun i denne browser; intet uploades, gemmes eller deles.</p>
   <p className="muted">Klassificér hver konto. Balancekonti, moms, bankposteringer og subtotaler skal ignoreres. Returposteringer modregnes på samme konto. Kontrollér fortegn og afstemning først.</p>
   <label className="field">Vælg økonomisk CSV<input type="file" accept=".csv,text/csv" disabled={reading} onChange={e=>void read(e.target.files?.[0])}/></label>
   {error&&<p role="alert">{error}</p>}
   {table&&<p><strong>Genkendt filtype:</strong> {format==="journal"?"Finansposteringer (bogføringskladde)":format==="debit-credit"?"Debet/kredit-eksport":format==="invoice"?"Fakturalinjer":format==="balance"?"Saldobalance – kræver periodekontrol":format==="financial"?"Økonomiske poster – kræver kontokontrol":"Ukendt format – vælg kolonner manuelt"}</p>}
   {format==="invoice"&&<p className="notice">Brug <a href="#invoice-csv">CSV-fakturaanalysen</a> til fakturalinjefiler. De skal ikke tolkes som en finanskladde.</p>}
   {format==="balance"&&<p className="notice">Saldo er ikke et transaktionsbeløb. Vælg kun periodens resultatkontobevægelser; undlad primo, ultimo eller kumulative saldi.</p>}
   {table&&mapping&&mapped&&<><p>{table.records.length} linjer fundet. Kontrollér forslag til kolonner og fortegn.</p><label className="field">Beløbsformat<select value={mapping.mode??"signed"} onChange={e=>update("mode",e.target.value==="debit-credit"?"debit-credit":"signed")}><option value="signed">Én beløbskolonne med fortegn</option><option value="debit-credit">Separate debet/kredit-kolonner</option></select></label>
   <div className="grid">{column("account","Kontonavn")}{column("accountCode","Kontonummer (valgfri)")}{mapping.mode==="debit-credit"?<>{column("debit","Debet")}{column("credit","Kredit")}</>:column("amount","Beløb")}{column("description","Beskrivelse (valgfri)")}{column("date","Dato (valgfri)")}</div>
   <div className="grid"><label className="field">Fortegn<select value={mapping.sign} onChange={e=>update("sign",e.target.value==="revenue-negative"?"revenue-negative":"revenue-positive")}><option value="revenue-positive">Indtægt +, omkostning −</option><option value="revenue-negative">Indtægt −, omkostning +</option></select></label><label className="field">Decimaltegn<select value={mapping.decimal} onChange={e=>update("decimal",e.target.value==="comma"?"comma":"dot")}><option value="comma">Komma (123,45)</option><option value="dot">Punktum (123.45)</option></select></label></div>
   <p><strong>{mapped.rows.length}</strong> gyldige linjer · <strong>{mapped.errors.length}</strong> fejl</p>
   {mapped.errors.slice(0,10).map((x,i)=><p role="alert" key={i}>Linje {x.line}: {x.message}</p>)}
   {mapped.rows.length>0&&<div className="table-wrap"><table className="table"><thead><tr><th>Kontonavn</th><th>Normaliseret beløb (DKK)</th><th>Dato</th></tr></thead><tbody>{mapped.rows.slice(0,5).map((x,i)=><tr key={i}><td>{x.account}</td><td>{money(x.amount)}</td><td>{x.transactionDate??"—"}</td></tr>)}</tbody></table></div>}
   {classificationError&&<p role="alert">{classificationError}</p>}
   {accounts.length>0&&<><h3>Kontoklassifikation og nettobeløb</h3><p className="muted">Kontroller og ret de automatiske forslag til indtægt, omkostning eller ignorer for hver konto. Ukendte konti kræver manuelt valg. Der regnes på nettobeløbet pr. konto, så kreditnotaer og tilbageførsler modregnes korrekt.</p>
    <p>{accounts.length} konti · {accounts.filter(a=>classification.has(a.account)).length} klassificeret</p>
    <div className="table-wrap"><table className="table"><thead><tr><th>Konto</th><th>Nettobeløb</th><th>Posteringer</th><th>Klassifikation</th></tr></thead><tbody>{accounts.map(a=><tr key={a.account}><td>{a.account}</td><td>{money(a.amount)}</td><td>{a.count}</td><td><select aria-label={"Klassificér "+a.account} value={classification.get(a.account)??""} onChange={e=>{const v=e.target.value;setClassification(prev=>{const n=new Map(prev);if(v==="revenue"||v==="expense"||v==="ignore")n.set(a.account,v);else n.delete(a.account);return n;});setAccepted(false);clearAnalysis();}}><option value="">Vælg</option><option value="revenue">Indtægt</option><option value="expense">Omkostning</option><option value="ignore">Ignorer</option></select></td></tr>)}</tbody></table></div>
    {classified&&<p>{classified.ignored} posteringer ignoreres.</p>}{classified?.errors.slice(0,10).map((e,i)=><p key={i} role="alert">{e}</p>)}
   </>}
   <label className="field"><input type="checkbox" checked={accepted} onChange={e=>{setAccepted(e.target.checked);clearAnalysis();}}/> Jeg har kontrolleret filtypen, de foreslåede kontoklassifikationer, valuta og fortegn, og filen indeholder kun syntetiske/anonymiserede driftsdata uden personoplysninger.</label>
   <button type="button" disabled={!accepted||!!mapped.errors.length||!classified||!!classified.errors.length||!classified.rows.length} onClick={run}>Kør lokal Profit Audit</button>
   </>}
   {detail&&<section style={{marginTop:18}}><h3>Økonomisk baseline · lokal test</h3><div className="grid"><div>Omsætning <strong>{money(detail.revenue)}</strong></div><div>Omkostninger <strong>{money(detail.costs)}</strong></div><div>Resultat <strong>{money(detail.profit)}</strong></div></div><h3>Muligheder og undersøgelsespunkter</h3>{findings.map((f,i)=><article className="finding" key={i}><strong>{f.title}</strong><p>{f.description}</p></article>)}<p className="muted">Periodens nettobeløb er beregnet på klassificerede driftskonti. Lokale fund gemmes ikke i CRM. Ingen besparelse er verificeret.</p></section>}
 </section>;
}
