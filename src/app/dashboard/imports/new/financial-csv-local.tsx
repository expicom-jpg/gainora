"use client";
import {useState} from "react";
import {readFinancialCsv,suggestFinancialMapping,mapFinancialCsv,type FinancialCsvTable,type FinancialCsvMapping} from "@/lib/profit-audit/financial-csv-local";
import {analyzeFinancialRows,type AuditDetail} from "@/lib/profit-audit/analysis";
import {runProfitAudit} from "@/lib/profit-audit/engine";
import type{AuditFinding}from "@/lib/profit-audit/types";
export default function FinancialCsvLocal(){
 const [table,setTable]=useState<FinancialCsvTable|null>(null),[mapping,setMapping]=useState<FinancialCsvMapping|null>(null),[accepted,setAccepted]=useState(false),[error,setError]=useState(""),[findings,setFindings]=useState<AuditFinding[]>([]),[detail,setDetail]=useState<AuditDetail|null>(null),[reading,setReading]=useState(false);
 const mapped=table&&mapping?mapFinancialCsv(table,mapping):null;
 const money=(n:number)=>n.toLocaleString("da-DK",{style:"currency",currency:"DKK"});
 function clearAnalysis(){setFindings([]);setDetail(null);}
 async function read(file?:File){
  setTable(null);setMapping(null);setAccepted(false);setError("");clearAnalysis();if(!file)return;
  if(file.size>3_000_000){setError("Filen er for stor (maks. 3 MB).");return;}
  setReading(true);try{const t=readFinancialCsv(await file.text());setTable(t);setMapping(suggestFinancialMapping(t));}catch(e){setError(e instanceof Error?e.message:"CSV-filen kunne ikke læses.");}finally{setReading(false);}
 }
 function update<K extends keyof FinancialCsvMapping>(key:K,value:FinancialCsvMapping[K]){if(mapping)setMapping({...mapping,[key]:value});setAccepted(false);clearAnalysis();}
 function run(){if(!accepted||!mapped||mapped.errors.length||!mapped.rows.length)return;setDetail(analyzeFinancialRows(mapped.rows));setFindings(runProfitAudit(mapped.rows));}
 const column=(key:"account"|"amount"|"description"|"date",title:string)=><label className="field">{title}<select value={mapping?.[key]??-1} onChange={e=>update(key,Number(e.target.value))}><option value={-1}>{key==="account"||key==="amount"?"Vælg kolonne":"Ingen"}</option>{table?.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>;
 return <section className="card" style={{marginTop:18}} id="financial-csv">
   <h2>Økonomisk import · CSV lokalt</h2><p className="muted">Vælg en syntetisk eller anonymiseret CSV med driftskonti og beløb i DKK. Filen og resultaterne behandles kun i denne browser; intet uploades, gemmes eller deles.</p>
   <p className="muted">Brug kun resultatopgørelsens indtægter og omkostninger, ikke balancekonti, moms, bankposteringer eller komplette dobbeltbogførte finanskladder. Kontrollér fortegn og afstemning først.</p>
   <label className="field">Vælg økonomisk CSV<input type="file" accept=".csv,text/csv" disabled={reading} onChange={e=>void read(e.target.files?.[0])}/></label>
   {error&&<p role="alert">{error}</p>}
   {table&&mapping&&mapped&&<><p>{table.records.length} linjer fundet. Vælg, hvordan kolonnerne skal forstås.</p><div className="grid">{column("account","Kontonavn")}{column("amount","Beløb")}{column("description","Beskrivelse (valgfri)")}{column("date","Dato (valgfri)")}</div>
   <div className="grid"><label className="field">Fortegn<select value={mapping.sign} onChange={e=>update("sign",e.target.value==="revenue-negative"?"revenue-negative":"revenue-positive")}><option value="revenue-positive">Indtægt +, omkostning −</option><option value="revenue-negative">Indtægt −, omkostning +</option></select></label><label className="field">Decimaltegn<select value={mapping.decimal} onChange={e=>update("decimal",e.target.value==="comma"?"comma":"dot")}><option value="comma">Komma (123,45)</option><option value="dot">Punktum (123.45)</option></select></label></div>
   <p><strong>{mapped.rows.length}</strong> gyldige linjer · <strong>{mapped.errors.length}</strong> fejl</p>
   {mapped.errors.slice(0,10).map((x,i)=><p role="alert" key={i}>Linje {x.line}: {x.message}</p>)}
   {mapped.rows.length>0&&<div className="table-wrap"><table className="table"><thead><tr><th>Kontonavn</th><th>Normaliseret beløb (DKK)</th><th>Dato</th></tr></thead><tbody>{mapped.rows.slice(0,5).map((x,i)=><tr key={i}><td>{x.account}</td><td>{money(x.amount)}</td><td>{x.transactionDate??"—"}</td></tr>)}</tbody></table></div>}
   <label className="field"><input type="checkbox" checked={accepted} onChange={e=>{setAccepted(e.target.checked);clearAnalysis();}}/> Jeg har kontrolleret kontoplan, valuta og fortegn, og filen indeholder kun syntetiske/anonymiserede driftsdata uden personoplysninger.</label>
   <button type="button" disabled={!accepted||!!mapped.errors.length||!mapped.rows.length} onClick={run}>Kør lokal Profit Audit</button>
   </>}
   {detail&&<section style={{marginTop:18}}><h3>Økonomisk baseline · lokal test</h3><div className="grid"><div>Omsætning <strong>{money(detail.revenue)}</strong></div><div>Omkostninger <strong>{money(detail.costs)}</strong></div><div>Resultat <strong>{money(detail.profit)}</strong></div></div><h3>Muligheder og undersøgelsespunkter</h3>{findings.map((f,i)=><article className="finding" key={i}><strong>{f.title}</strong><p>{f.description}</p></article>)}<p className="muted">Lokale fund gemmes ikke i CRM eller under den permanente mulighedsliste. Ingen besparelse er verificeret.</p></section>}
 </section>;
}
