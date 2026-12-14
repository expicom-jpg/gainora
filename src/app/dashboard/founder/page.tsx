import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth-page";
import { canViewFounderDemo } from "@/lib/founder-demo";
import WorkspaceOverview from "../workspace-overview";

export const dynamic = "force-dynamic";

const areas = [
 {title:"Salg og partnernetværk",desc:"Se salgspipeline, prioritering og partnerprocesser med fiktive data.",href:"/dashboard/sales",label:"Åbn salgsdemo"},
 {title:"Personligt arbejdsbord",desc:"Ugeoverblik, opgaver og aftaler. Kræver verificeret databaseopsætning til brug.",href:"/dashboard/planner",label:"Åbn arbejdsbord"},
 {title:"Google Workspace",desc:"Kalender- og Gmail-kladdemoduler, særskilt samtykke og kontoafgrænsning.",href:"/dashboard/integrations/workspace",label:"Åbn Workspace"},
 {title:"Profit Audit",desc:"Testflow med syntetiske regnskabsdata. Ingen rigtige kundeoplysninger.",href:"/dashboard/imports/new",label:"Åbn Profit Audit"}
];
const gates = [
 ["Adgang og roller","Godkendte roller og invitationer; negative adgangstests"],
 ["CRM og partnerlås","Reelle lead-, CVR- og ejerskabsflows skal valideres"],
 ["Økonomi og betaling","Faktiske integrationer og afstemning må ikke aktiveres i demoen"],
 ["Sikkerhed og audit","Tenant-isolation, logning og produktionsgodkendelse"]
];
export default async function FounderDemoPage(){
 const user=await requirePageUser();
 if(!canViewFounderDemo(user)) redirect("/dashboard");
 return <main className="page">
  <div className="eyebrow">Gainora · Founder Workspace</div>
  <h1>Master Control – mødedemo</h1>
  <p className="lead">Ledelsesoverblik for Gainora: fra salg, onboarding og økonomisk indsigt til handling og dokumenteret værdi.</p>
  <div className="notice">Demonstration af ledelsesarbejdsbordet. Ingen privilegerede administrationstransaktioner, live CRM-data eller kundedata. Dette er ikke en godkendelse af produktionsmiljøet.</div>
  <div className="grid" style={{marginTop:18}}>
   <section className="card"><div className="muted">Pilotmål (illustration)</div><div className="metric">5</div><p>Virksomheder i første pilotforløb.</p></section>
   <section className="card"><div className="muted">Arbejdsgang</div><div className="metric">Audit</div><p>Analyse → prioritering → handling → effekt.</p></section>
   <section className="card"><div className="muted">Driftsstatus</div><div className="metric">Demo</div><p>Afventer frigivelsesgate for realdata.</p></section>
  </div>
  <section className="card" style={{marginTop:18}}><h2>Ledelsens arbejdsområder</h2><div className="grid">{areas.map(a=><section className="card" key={a.title}><h3>{a.title}</h3><p className="muted">{a.desc}</p><Link className="btn secondary" href={a.href}>{a.label}</Link></section>)}</div></section>
  <WorkspaceOverview user={user}/>
  <section className="card" style={{marginTop:18}}><h2>Frigivelseskrav før drift</h2><div className="table-wrap"><table className="table"><thead><tr><th>Område</th><th>Skal godkendes</th></tr></thead><tbody>{gates.map(([a,b])=><tr key={a}><td>{a}</td><td>{b}</td></tr>)}</tbody></table></div></section>
  <p><Link href="/dashboard">Tilbage til dashboard</Link></p>
 </main>;
}
