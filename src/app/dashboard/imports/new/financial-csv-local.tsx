"use client";
import {useState} from "react";
import {readFinancialCsv,detectFinancialCsv,prepareFinancialCsv,mapFinancialCsv,type FinancialCsvTable,type FinancialCsvMapping} from "@/lib/profit-audit/financial-csv-local";
import {analyzeFinancialRows} from "@/lib/profit-audit/analysis";
import {buildValueReview,valueScenario} from "@/lib/profit-audit/value-review";
import{accountNets,classifyFinancialRows,suggestAccountClasses,type AccountClass}from "@/lib/profit-audit/financial-account-classification";
export default function FinancialCsvLocal(){
 const [table,setTable]=useState<FinancialCsvTable|null>(null),[mapping,setMapping]=useState<FinancialCsvMapping|null>(null),[dataAllowed,setDataAllowed]=useState(false),[formatConfirmed,setFormatConfirmed]=useState(false),[requiresReview,setRequiresReview]=useState(false),[error,setError]=useState(""),[reading,setReading]=useState(false);
 const [classification,setClassification]=useState<Map<string,AccountClass>>(new Map());
 const [scenarioGroup,setScenarioGroup]=useState(""),[scenarioPct,setScenarioPct]=useState(5);
 const format=table?detectFinancialCsv(table):null;
 const mapped=table&&mapping&&format!=="invoice"?mapFinancialCsv(table,mapping):null;
 let accounts:ReturnType<typeof accountNets>=[],classified:ReturnType<typeof classifyFinancialRows>|null=null,classificationError="";
 if(mapped&&!mapped.errors.length){try{accounts=accountNets(mapped.rows);classified=classifyFinancialRows(mapped.rows,classification);}catch{classificationError="Beløbene kan ikke beregnes sikkert. Kontrollér fil og enheder.";}}
 const money=(n:number)=>n.toLocaleString("da-DK",{style:"currency",currency:"DKK"});
 const unresolved=accounts.filter(a=>!classification.has(a.account));
 const ready=dataAllowed&&!reading&&!!mapped&&!mapped.errors.length&&!classificationError&&!!classified&&!classified.errors.length&&classified.rows.length>0&&(!requiresReview||formatConfirmed);
 const detail=ready&&classified?analyzeFinancialRows(classified.rows):null;
 const review=ready&&mapped?buildValueReview(mapped.rows,classification):null;
 const scenarioBase=review?.opportunities.find(o=>o.id===scenarioGroup);
 const scenario=review&&scenarioBase?valueScenario(scenarioBase.cost,scenarioPct,review.profit):null;
 function reset(){setScenarioGroup("");setScenarioPct(5);setTable(null);setMapping(null);setClassification(new Map());setFormatConfirmed(false);setRequiresReview(false);setError("");}
 async function read(file?:File){
  reset();if(!file||!dataAllowed)return;
  if(file.size>3_000_000){setError("Filen er for stor (maks. 3 MB).");return;}
  setReading(true);try{const t=readFinancialCsv(await file.text());const {mapping:m,requiresReview:review}=prepareFinancialCsv(t);setTable(t);setMapping(m);setRequiresReview(review);if(detectFinancialCsv(t)!=="invoice"){const preview=mapFinancialCsv(t,m);if(!preview.errors.length)setClassification(suggestAccountClasses(preview.rows));}}catch(e){setError(e instanceof Error?e.message:"CSV-filen kunne ikke læses.");}finally{setReading(false);}
 }
 function update<K extends keyof FinancialCsvMapping>(key:K,value:FinancialCsvMapping[K]){setScenarioGroup("");if(mapping){const next={...mapping,[key]:value};setMapping(next);if(table){const p=mapFinancialCsv(table,next);setClassification(p.errors.length?new Map():suggestAccountClasses(p.rows));}}setRequiresReview(true);setFormatConfirmed(false);}
 const column=(key:"account"|"accountCode"|"amount"|"debit"|"credit"|"description"|"date",title:string)=><label className="field">{title}<select value={mapping?.[key]??-1} onChange={e=>update(key,Number(e.target.value))}><option value={-1}>{key==="account"||key==="amount"?"Vælg kolonne":"Ingen"}</option>{table?.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>;
 const accountChoice=(account:string)=><select aria-label={"Klassificér "+account} value={classification.get(account)??""} onChange={e=>{const v=e.target.value;setClassification(prev=>{const n=new Map(prev);if(v==="revenue"||v==="expense"||v==="ignore")n.set(account,v);else n.delete(account);return n;});}}><option value="">Vælg</option><option value="revenue">Indtægt</option><option value="expense">Omkostning</option><option value="ignore">Ignorer</option></select>;
 return <section className="card" style={{marginTop:18}} id="financial-csv">
   <h2>Økonomisk import · CSV lokalt</h2><p className="muted">Vælg en syntetisk eller anonymiseret CSV med driftskonti og beløb i DKK. Filen og resultaterne behandles kun i denne browser; intet uploades, gemmes eller deles.</p>
   <p className="muted">Gainora genkender filtype, kolonner og konti automatisk. Balancekonti, moms og betalinger holdes uden for resultatet, og tilbageførsler modregnes. Kun tvetydige forhold kræver din hjælp.</p>
   <label className="field"><input type="checkbox" checked={dataAllowed} disabled={reading} onChange={e=>{setDataAllowed(e.target.checked);reset();}}/> Filen indeholder kun syntetiske eller anonymiserede driftsdata i DKK uden personoplysninger.</label>
   <label className="field">Vælg økonomisk CSV<input type="file" accept=".csv,text/csv" disabled={reading||!dataAllowed} onChange={e=>{const file=e.target.files?.[0];e.target.value="";void read(file);}}/></label>
   {error&&<p role="alert">{error}</p>}
   {table&&<p><strong>Genkendt filtype:</strong> {format==="journal"?"Finansposteringer (bogføringskladde)":format==="debit-credit"?"Debet/kredit-eksport":format==="invoice"?"Fakturalinjer":format==="balance"?"Saldobalance – kræver periodekontrol":format==="financial"?"Økonomiske poster – kræver formatkontrol":"Ukendt format – vælg kolonner manuelt"}</p>}
   {format==="invoice"&&<p className="notice">Brug <a href="#invoice-csv">CSV-fakturaanalysen</a> til fakturalinjefiler. De skal ikke tolkes som en finanskladde.</p>}
   {format==="balance"&&<p className="notice">Saldo er ikke et transaktionsbeløb. Vælg kun periodens resultatkontobevægelser; undlad primo, ultimo eller kumulative saldi.</p>}
   {table&&mapping&&mapped&&<><p>{table.records.length} linjer fundet.</p><details open={requiresReview&&!formatConfirmed||mapped.errors.length>0}><summary>Filformat og kolonner {requiresReview&&!formatConfirmed?"· kræver afklaring":"· se automatisk valg"}</summary><label className="field">Beløbsformat<select value={mapping.mode??"signed"} onChange={e=>update("mode",e.target.value==="debit-credit"?"debit-credit":"signed")}><option value="signed">Én beløbskolonne med fortegn</option><option value="debit-credit">Separate debet/kredit-kolonner</option></select></label>
   <div className="grid">{column("account","Kontonavn")}{column("accountCode","Kontonummer (valgfri)")}{mapping.mode==="debit-credit"?<>{column("debit","Debet")}{column("credit","Kredit")}</>:column("amount","Beløb")}{column("description","Beskrivelse (valgfri)")}{column("date","Dato (valgfri)")}</div>
   <div className="grid"><label className="field">Fortegn<select value={mapping.sign} onChange={e=>update("sign",e.target.value==="revenue-negative"?"revenue-negative":"revenue-positive")}><option value="revenue-positive">Indtægt +, omkostning −</option><option value="revenue-negative">Indtægt −, omkostning +</option></select></label><label className="field">Decimaltegn<select value={mapping.decimal} onChange={e=>update("decimal",e.target.value==="comma"?"comma":"dot")}><option value="comma">Komma (123,45)</option><option value="dot">Punktum (123.45)</option></select></label></div>
   {requiresReview&&<label className="field"><input type="checkbox" checked={formatConfirmed} onChange={e=>setFormatConfirmed(e.target.checked)}/> Bekræft kolonner, fortegn, DKK og at beløbene er bevægelser for én periode (ikke primo-/ultimosaldi).</label>}
   </details><p><strong>{mapped.rows.length}</strong> gyldige linjer · <strong>{mapped.errors.length}</strong> fejl</p>
   {mapped.errors.slice(0,10).map((x,i)=><p role="alert" key={i}>Linje {x.line}: {x.message}</p>)}
   {mapped.rows.length>0&&<div className="table-wrap"><table className="table"><thead><tr><th>Kontonavn</th><th>Normaliseret beløb (DKK)</th><th>Dato</th></tr></thead><tbody>{mapped.rows.slice(0,5).map((x,i)=><tr key={i}><td>{x.account}</td><td>{money(x.amount)}</td><td>{x.transactionDate??"—"}</td></tr>)}</tbody></table></div>}
   {classificationError&&<p role="alert">{classificationError}</p>}
   {accounts.length>0&&<><h3>Automatisk kontoklassifikation</h3>
    <p><strong>{accounts.length-unresolved.length} af {accounts.length} konti</strong> klassificeret · {classified?.ignored??0} posteringer sorteret fra resultatet.</p>
    {unresolved.length>0&&<><p className="notice">Gainora mangler sikker klassifikation af {unresolved.length} konti. Afklar kun disse konti, ikke hver postering. Resultatet afventer afklaring.</p><div className="table-wrap"><table className="table"><thead><tr><th>Konto</th><th>Nettobeløb</th><th>Posteringer</th><th>Klassifikation</th></tr></thead><tbody>{unresolved.map(a=><tr key={a.account}><td>{a.account}</td><td>{money(a.amount)}</td><td>{a.count}</td><td>{accountChoice(a.account)}</td></tr>)}</tbody></table></div></>}
    {classified?.errors.filter(e=>!e.startsWith("Klassificér konto:")).slice(0,10).map((e,i)=><p key={i} role="alert">{e}</p>)}
    <details><summary>Se eller ret hele kontoklassifikationen (valgfrit)</summary><div className="table-wrap"><table className="table"><thead><tr><th>Konto</th><th>Nettobeløb</th><th>Posteringer</th><th>Klassifikation</th></tr></thead><tbody>{accounts.map(a=><tr key={a.account}><td>{a.account}</td><td>{money(a.amount)}</td><td>{a.count}</td><td>{accountChoice(a.account)}</td></tr>)}</tbody></table></div></details>
   </>}
   {ready&&<p className="notice" role="status">Automatisk analyse færdig. Ingen manuel gennemgang af posteringer nødvendig.</p>}
   </>}
   {detail&&review&&<section style={{marginTop:18}}>
    <h2>Gainora Profit Audit · fra tal til handling</h2>
    <p className="muted">{review.period?"Datoer for resultatposteringer: "+review.period.start+" – "+review.period.end+". ":"Dateringen er ikke fuldstændig. "}{review.includedCount} resultatposteringer og {review.ignoredCount} udeladte balance-/andre posteringer. Filens fuldstændighed er ikke verificeret.</p>
    <div className="grid"><div>Omsætning <strong>{money(detail.revenue)}</strong></div><div>Omkostninger <strong>{money(detail.costs)}</strong></div><div>Resultat <strong>{money(detail.profit)}</strong></div><div>Resultatmargin <strong>{review.margin===null?"Ikke beregnelig":review.margin.toLocaleString("da-DK")+" %"}</strong></div></div>
    {review.breakEvenGap>0&&<p className="notice"><strong>Afstand til nulresultat: {money(review.breakEvenGap)}</strong>. Ved uændret omsætning og øvrige forhold kræver nulresultat en tilsvarende nettoforbedring. Dette er ikke en verificeret besparelse.</p>}
    <h3>Prioriteret handlingsplan</h3><p className="muted">Rækkefølgen er baseret på registreret nettoudgift, ikke forventet besparelse. Hvert beløb indgår kun i én kategori.</p>
    {review.opportunities.map((o,i)=><article className="finding" key={o.id}>
     <h4>{i+1}. {o.title}</h4><div className="grid"><div>Registreret nettoudgift <strong>{money(o.cost)}</strong></div><div>Andel af omkostninger <strong>{o.share===null?"—":o.share.toLocaleString("da-DK")+" %"}</strong></div><div>Datagrundlag <strong>{o.postingCount} posteringer</strong></div></div>
     <p><strong>Handling:</strong> {o.action}</p><p><strong>For at dokumentere potentialet:</strong> {o.evidence}</p>
     <details><summary>Se konti bag fundet</summary><div className="table-wrap"><table className="table"><thead><tr><th>Konto</th><th>Nettoudgift</th><th>Posteringer</th></tr></thead><tbody>{o.accounts.map(a=><tr key={a.account}><td>{a.account}</td><td>{money(a.cost)}</td><td>{a.count}</td></tr>)}</tbody></table></div></details>
     <p className="muted">Status: undersøgelsespunkt · besparelse ikke dokumenteret.</p>
    </article>)}
    <h3>Økonomisk udvikling pr. måned</h3>{review.months.length?<div className="table-wrap"><table className="table"><thead><tr><th>Måned</th><th>Omsætning</th><th>Omkostninger</th><th>Resultat</th></tr></thead><tbody>{review.months.map(m=><tr key={m.month}><td>{m.month}</td><td>{money(m.revenue)}</td><td>{money(m.costs)}</td><td>{money(m.profit)}</td></tr>)}</tbody></table></div>:<p className="muted">Ingen sikker månedsopdeling: transaktionsdatoer mangler eller er ufuldstændige.</p>}
    <p className="muted">Viser kun måneder med resultatposteringer. Kreditnotaer og tilbageførsler modregnes i den oprindelige kontotype; negative nettoomkostninger i en måned kan derfor forekomme. Ingen antagelse om fulde måneder.</p>
    <h3>Hvad nu hvis? · scenarie for perioden</h3><p>Vælg ét undersøgelsesområde og afprøv en hypotetisk nettoreduktion, hvis øvrige forhold er uændrede. Ingen årlig fremskrivning eller løfte om besparelse.</p>
    <label className="field">Område<select value={scenarioGroup} onChange={e=>setScenarioGroup(e.target.value)}><option value="">Vælg et område</option>{review.opportunities.map(o=><option key={o.id} value={o.id}>{o.title} · {money(o.cost)}</option>)}</select></label>
    <label className="field">Antaget reduktion<select value={scenarioPct} onChange={e=>setScenarioPct(Number(e.target.value))}>{[1,3,5,10,15].map(p=><option key={p} value={p}>{p} %</option>)}</select></label>
    {scenario&&<div className="grid"><div>Illustrativ resultatforbedring <strong>{money(scenario.improvement)}</strong></div><div>Resultat i samme periode <strong>{money(scenario.result)}</strong></div></div>}
    <p className="muted">Gainora viser sporbare observationer og næste handling. Ingen besparelse er verificeret. Analysen foregår lokalt, og fund gemmes ikke i CRM.</p>
   </section>}
 </section>;
}
