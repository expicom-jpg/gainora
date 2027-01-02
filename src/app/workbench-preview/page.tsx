import Link from "next/link";
import { notFound } from "next/navigation";
import { workbenchLoginTarget } from "@/lib/login-destination";
import { requirePageUser } from "@/lib/auth-page";
import { canViewFounderDemo } from "@/lib/founder-demo";
import { canViewSalesDemo } from "@/lib/sales-demo";
import { prioritizeLead, summarizePipeline, type LeadSignal, type SalesStage } from "@/lib/sales/workbench";
import DemoCrmWorkspace from "./demo-crm-workspace";

export const dynamic = "force-dynamic";

// A narrow demonstration: edits live only in browser memory. The only backend request is authentication.
// It never reads organizations, CRM, accounting, Workspace, or customer data.
const allowedPreview = () =>
  process.env.VERCEL_ENV === "preview" &&
  process.env.NEXT_PUBLIC_APP_ENV === "staging" &&
  process.env.REAL_CUSTOMER_DATA_READY === "false" &&
  process.env.CRM_LIVE_ENABLED === "false" &&
  process.env.CVR_LOOKUP_ENABLED === "false" &&
  process.env.GOOGLE_WORKSPACE_ENABLED === "false" &&
  process.env.GOOGLE_WORKSPACE_GMAIL_DRAFTS_ENABLED === "false";

const stages: Record<SalesStage, string> = {
  new:"Ny",qualified:"Kvalificeret",audit:"Profit Audit",offered:"Tilbud",won:"Kunde",lost:"Afsluttet"
};
const demoLeads: LeadSignal[] = [
  {id:"demo-1",company:"Demo A · Restaurant",stage:"qualified",sectorFit:2,valuePotential:2,buyingSignal:2,nextActionAt:"2026-12-22",blocked:false,ownership:"mine"},
  {id:"demo-2",company:"Demo B · Engros",stage:"audit",sectorFit:2,valuePotential:2,buyingSignal:1,nextActionAt:null,blocked:false,ownership:"mine"},
  {id:"demo-3",company:"Demo C · Håndværk",stage:"new",sectorFit:1,valuePotential:2,buyingSignal:1,nextActionAt:null,blocked:false,ownership:"mine"},
  {id:"demo-4",company:"Demo D · Detail",stage:"offered",sectorFit:2,valuePotential:1,buyingSignal:2,nextActionAt:"2026-12-22",blocked:false,ownership:"mine"}
];

export default async function WorkbenchPreview({searchParams}:{searchParams:Promise<{view?:string|string[];stage?:string|string[]}>}) {
  if(!allowedPreview()) notFound();
  const query=await searchParams;
  const user=await requirePageUser(workbenchLoginTarget(query.view));
  const founder=canViewFounderDemo(user);
  const seller=canViewSalesDemo(user);
  if(!founder&&!seller) notFound();
  const sales=!founder || query.view==="sales";
  const stage=(typeof query.stage==="string" && Object.hasOwn(stages,query.stage))?query.stage as SalesStage:null;
  const all=demoLeads.map(lead=>({lead,suggestion:prioritizeLead(lead,"2026-12-22")})).sort((a,b)=>b.suggestion.score-a.suggestion.score);
  const shown=all.filter(x=>!stage||x.lead.stage===stage);
  const summary=summarizePipeline(demoLeads);
  return <main className="page" lang="da" style={{maxWidth:1120}}>
    <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
      <div className="brand" style={{color:"#102d35"}}>Gainora<span>.</span></div>
      <span className="pill">Privat test · ingen kundedata</span>
      <form method="post" action="/auth/signout"><button className="secondary">Log ud</button></form>
    </header>
    <div className="actions" style={{marginBottom:24}}>
      {founder&&<Link className={"btn"+(!sales?"":" secondary")} href="/workbench-preview?view=founder">Master Control</Link>}
      <Link className={"btn"+(sales?"":" secondary")} href="/workbench-preview?view=sales">Sales &amp; Partner Hub</Link>
    </div>
    <h1>{sales?"Sales & Partner Hub":"Master Control"}</h1>
    <p className="lead">{sales?"Prioritér kundeemner, gennemgå pipeline og planlæg næste skridt.":"Overblik over salg, planlagte pilotforløb, økonomisk kundeværdi og lanceringskrav."}</p>
    <p className="notice">Alle virksomheder og tal nedenfor er illustrative testdata. Ingen live CVR, CRM, Workspace, betaling eller regnskabsimport. Rettelser i demoen påvirker ikke kundeoplysninger eller roller.</p>
    {sales?<><div className="grid">
      <section className="card"><div className="muted">Oprindelige aktive demoemner</div><div className="metric">{summary.active}</div></section>
      <section className="card"><div className="muted">Oprindelige kvalificerede demoemner</div><div className="metric">{summary.qualified}</div></section>
      <section className="card"><div className="muted">Pilotmål</div><div className="metric">5</div><p className="muted">Målsætning, ikke accepterede kunder</p></section>
    </div>
    <section className="card" style={{marginTop:18}}>
      <h2>Pipeline · eksempler</h2>
      <form method="get" action="/workbench-preview" className="actions" style={{alignItems:"end"}}>
        <input type="hidden" name="view" value="sales"/>
        <label className="field" style={{flex:1,minWidth:160}}>Salgsfase<select name="stage" defaultValue={stage??""}><option value="">Alle faser</option>{Object.entries(stages).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
        <button type="submit">Filtrér pipeline</button>
      </form>
      <DemoCrmWorkspace rows={all.map(({lead,suggestion})=>({id:lead.id,company:lead.company,stage:stages[lead.stage],priority:`${suggestion.priority==="high"?"Høj":suggestion.priority==="medium"?"Mellem":"Lav"} · ${suggestion.score}`,nextStep:suggestion.nextStep}))} visibleIds={shown.map(({lead})=>lead.id)}/>{shown.length===0&&<p>Ingen oprindelige demoemner i den valgte fase.</p>}
    </section>
    <section className="card" style={{marginTop:18}}><h2>Eksempel på ugeopgaver</h2><ul><li>Kvalificér Demo A</li><li>Gennemgå et syntetisk Profit Audit for Demo B</li><li>Forbered oplæg til pilotforløb</li></ul></section></>
    :<><div className="grid">
      <section className="card"><div className="muted">Pilotmål</div><div className="metric">5</div><p className="muted">Planlagt, ikke faktiske kunder</p></section>
      <section className="card"><div className="muted">Aktive demoemner</div><div className="metric">{summary.active}</div><p className="muted">Illustreret salgsaktivitet</p></section>
      <section className="card"><div className="muted">Driftsstatus</div><div className="metric">Test</div><p className="muted">Reelle data er blokeret</p></section>
    </div>
    <section className="card" style={{marginTop:18}}><h2>Fra indsigt til dokumenteret værdi</h2><p>Import → Profit Audit → godkendelse → handling → dokumenteret effekt.</p><div className="grid">
      <section className="card"><div className="muted">Illustreret baseline</div><div className="metric">100.000 kr.</div></section>
      <section className="card"><div className="muted">Illustreret estimat</div><div className="metric">10.000 kr.</div></section>
      <section className="card"><div className="muted">Dokumenteret realiseret effekt</div><div className="metric">Ikke målt</div></section>
    </div></section>
    <section className="card" style={{marginTop:18}}><h2>Frigivelseskrav</h2><ul><li>Login og roller: faktiske testbrugere skal verificeres.</li><li>Adgangskontrol: tenant-isolation og audit skal godkendes.</li><li>CRM: nøgleformat og serverforbindelse skal rettes.</li><li>Pilot: kundedata må ikke åbnes før særskilt godkendelse.</li></ul><Link className="btn" href="/workbench-preview?view=sales">Gennemgå salgsarbejdsbordet</Link></section></>}
    <footer className="muted" style={{marginTop:24}}>Feedbackversion · kun fiktive lokale demoændringer; produktionsdrift og live integrationer er ikke omfattet.</footer>
  </main>
}
