import Link from "next/link";
import { analyzePublicProfile, type PublicCompanyProfile } from "@/lib/sales/public-company-profile";
import { prioritizeLead, summarizePipeline, type LeadSignal } from "@/lib/sales/workbench";

import { canLookupCvr, lookupCvr } from "@/lib/sales/cvr";
import { canCaptureCrm, crmCaptureConfig } from "@/lib/sales/crm-capture";
import CrmCaptureButton from "./crm-capture-button";
import { getCrmSellerOptions,getPilotCandidates } from "@/lib/sales/crm-sellers-server";
import {canViewSalesDemo} from "@/lib/sales-demo";
import { requirePageUser } from "@/lib/auth-page";
import WorkspaceOverview from "../workspace-overview";

export const dynamic = "force-dynamic";

// Deliberately fictional sample companies: do not fetch or display protected CRM rows.
// No contact details, automatic outreach or live CRM write actions.
const demoLeads: LeadSignal[] = [
  { id: "demo-1", company: "Demo Produktion ApS", stage: "qualified", sectorFit: 2, valuePotential: 2, buyingSignal: 2, nextActionAt: "2026-11-18", blocked: false, ownership: "mine" },
  { id: "demo-2", company: "Eksempel Service ApS", stage: "new", sectorFit: 2, valuePotential: 1, buyingSignal: 1, nextActionAt: null, blocked: false, ownership: "mine" },
  { id: "demo-3", company: "Fiktiv Handel ApS", stage: "audit", sectorFit: 1, valuePotential: 2, buyingSignal: 2, nextActionAt: "2026-11-30", blocked: false, ownership: "mine" }
];
const demoProfile: PublicCompanyProfile = {
  cvr: "12345678", name: "Demo Produktion ApS", industry: "Fremstilling (demo)",
  status: "Aktiv (demo)", foundedAt: "2017-04-03", municipality: "Eksempelkommune", employees: 32,
  metrics: {
    grossProfit: { value: 12400000, year: 2025, source: "Fiktiv årsrapport", publishedAt: null },
    netProfit: { value: 680000, year: 2025, source: "Fiktiv årsrapport", publishedAt: null },
    equity: { value: 2500000, year: 2025, source: "Fiktiv årsrapport", publishedAt: null },
    assets: { value: 9000000, year: 2025, source: "Fiktiv årsrapport", publishedAt: null }
  }
};
const labels: Record<LeadSignal["stage"], string> = {
  new: "Ny", qualified: "Kvalificeret", audit: "Profit Audit",
  offered: "Tilbud", won: "Kunde", lost: "Afsluttet"
};

export default async function SalesWorkbenchPage({searchParams}: {searchParams: Promise<{cvr?: string | string[]}>}) {
  const user = await requirePageUser();
  const cvrAvailable=canLookupCvr(user);
  const captureAllowed=canCaptureCrm(user,crmCaptureConfig());
  const crmSellers=captureAllowed?await getCrmSellerOptions(user):[];
  const pilots=captureAllowed?await getPilotCandidates(user):null;
  const {cvr}=await searchParams;
  const result=cvrAvailable && cvr!==undefined ? await lookupCvr(cvr,process.env.CVR_API_KEY!) : null;
  const metrics = summarizePipeline(demoLeads);
  const today = new Date().toISOString().slice(0, 10);
  const leads = demoLeads.map(lead => ({ lead, suggestion: prioritizeLead(lead, today) }))
    .sort((a, b) => b.suggestion.score - a.suggestion.score);
  return <main className="page">
    <div className="eyebrow">Gainora · Sales Workspace</div>
    <h1>Mortens salgsarbejdsbord</h1>
    <p className="lead">Et sikkert designudkast til leadprioritering, salgsopfølgning og pipeline. <strong>Pipeline og regnskabstal er fiktive demonstrationsdata.</strong></p>
    <div className="notice">{captureAllowed?"Isoleret CRM-testadgang: anvend kun godkendte testdata. Ingen udsendelse af beskeder.":"Demo alene: CRM-adgang og sælgertilknytning er endnu ikke frigivet. Offentlige CVR-opslag vises særskilt, uden lagring. Ingen udsendelse af beskeder eller ændringer til leads."}</div>
    <WorkspaceOverview user={user} />
    <section className="card" style={{marginTop:18}}>
      <h2>Økonomisk rådgivning og Profit Audit</h2>
      <p className="muted">Gennemfør hele salgsdialogens testflow: økonomiske data, Profit Audit og fund. Brug kun syntetiske eller anonymiserede testdata. CVR-opslag er ikke i sig selv økonomisk dokumentation.</p>
      <div className="actions"><Link className="btn secondary" href="/dashboard/imports/new#financial-csv">Økonomisk import</Link><Link className="btn" href="/dashboard/imports/new#profit-audit-demo">Kør Profit Audit (demo)</Link><Link className="btn secondary" href="/dashboard/opportunities">Se muligheder</Link></div>
    </section>
    {cvrAvailable && <section className="card" style={{marginTop:18}}>
      <h2>Live CVR-opslag · test</h2><p className="muted">Slå en offentlig virksomhed op via Datafordeleren. Ingen registrering i CRM, ingen ejerpersoner og ingen regnskabstal.</p>
      <form method="get" action="/dashboard/sales"><label htmlFor="cvr">CVR-nummer (8 cifre)</label> <input id="cvr" name="cvr" inputMode="numeric" pattern="[1-9][0-9]{7}" maxLength={8} required defaultValue={typeof cvr==="string" ? cvr.slice(0,8) : ""}/> <button type="submit">Slå op</button></form>
      {result && <div role="status" style={{marginTop:12}}>{result.kind==="found" ? <><strong>{result.name}</strong><p>CVR: {result.cvr} · Registerstatus: {result.status ?? "Ikke oplyst"}</p><p className="muted">Kilde: Datafordeleren · CVR, aktuelt opslag.</p>
      {result.profile ? <div style={{marginTop:12}}><h3>Virksomhedsprofil</h3>
        <dl><dt>Virksomhedsform</dt><dd>{result.profile.companyForm ?? "Ikke oplyst"}</dd><dt>Startdato</dt><dd>{result.profile.started ?? "Ikke oplyst"}</dd>{result.profile.ceased && <><dt>Ophørsdato</dt><dd>{result.profile.ceased}</dd></>}
        <dt>Virksomhedsadresse</dt><dd>{[result.profile.address,result.profile.city,result.profile.municipality].filter(Boolean).join(" · ") || "Ikke oplyst"}</dd>
        <dt>Brancher</dt><dd>{result.profile.branches.length ? result.profile.branches.map((b,i)=><div key={i}>{[b.code,b.label].filter(Boolean).join(" · ")}</div>) : "Ikke oplyst"}</dd>
        <dt>Reklamebeskyttelse</dt><dd>{result.profile.advertisingProtection==="protected" ? "Reklamebeskyttet – CVR-kontaktdata må ikke bruges til markedsføring" : result.profile.advertisingProtection==="unprotected" ? "Ikke reklamebeskyttet i CVR – kontaktgrundlag skal stadig kontrolleres" : "Ukendt – kontakt må ikke baseres på dette opslag"}</dd>
        <dt>Hentet</dt><dd>{new Date(result.profile.retrievedAt).toLocaleString("da-DK",{timeZone:"Europe/Copenhagen"})}</dd></dl>
        <p className="muted">Ingen automatisk kontakt, ejerpersoner eller regnskabsdata.</p><CrmCaptureButton key={result.cvr} cvr={result.cvr} salesperson={canViewSalesDemo(user)} enabled={captureAllowed && crmSellers.length>0 && result.status?.toLowerCase()==="aktiv"} sellers={crmSellers}/></div> : <p className="muted">Udvidede registerfelter er ikke tilgængelige i dette opslag.</p>}</> : result.kind==="invalid" ? "Indtast et gyldigt CVR-nummer." : result.kind==="missing" ? "Ingen aktuel virksomhed fundet." : result.kind==="ambiguous" ? "Registerdata kunne ikke entydigt identificeres." : result.kind==="unavailable" ? "CVR-opslaget kunne ikke gennemføres. Testkode: " + result.code : "CVR-opslaget kunne ikke gennemføres."}</div>}
    </section>}
    <section className="card" style={{marginTop:18}} id="pilotkunder">
      <h2>Pilotkunder · kandidater</h2><p className="muted">Mål: fem virksomheder til pilotforløb. Find en virksomhed via CVR, vælg ansvarlig sælger og gem som pilotemne. Registrering er ikke accept af pilotvilkår eller adgang til økonomiske data.</p>
      {pilots===null?<p className="notice">Pilotregistrering afventer godkendt isoleret CRM-testdatabase og verificeret sælgeradgang. Ingen virkelige pilotemner gemmes endnu.</p>:<><p><strong>{pilots.length}</strong> registrerede pilotemner · mål 5 (ikke antal accepterede pilotkunder)</p>{pilots.length>0?<div className="table-wrap"><table className="table"><thead><tr><th>Virksomhed</th><th>CVR</th><th>Ansvarlig</th><th>Salgsfase</th></tr></thead><tbody>{pilots.map(p=><tr key={p.lead_id}><td>{p.company_name}</td><td>{p.cvr_number}</td><td>{p.seller_name}</td><td>{labels[p.lead_status as LeadSignal["stage"]]??"Ukendt"}</td></tr>)}</tbody></table></div>:<p>Ingen registrerede pilotemner i test-CRM.</p>}</>}
    </section>
    <div className="grid" style={{marginTop:18}}>
      <section className="card"><div className="muted">Aktive demo-leads</div><div className="metric">{metrics.active}</div></section>
      <section className="card"><div className="muted">Kvalificerede demo-leads</div><div className="metric">{metrics.qualified}</div></section>
      <section className="card"><div className="muted">Demo-konverteringer</div><div className="metric">{metrics.won}</div></section>
    </div>
    <section className="card" style={{marginTop:18}}>
      <h2>Pipeline og anbefalede næste skridt</h2>
      <p className="muted">Prioritering bygger på branchematch, muligt potentiale, dokumenterede købssignaler og opfølgningsdato. En sælger skal godkende enhver kontakt.</p>
      <div className="table-wrap"><table className="table"><thead><tr><th>Virksomhed (demo)</th><th>Fase</th><th>Prioritet</th><th>Foreslået handling</th><th>Begrundelse</th></tr></thead><tbody>
        {leads.map(({lead,suggestion}) => <tr key={lead.id}>
          <td>{lead.company}</td><td><span className="status">{labels[lead.stage]}</span></td>
          <td>{suggestion.priority === "high" ? "Høj" : suggestion.priority === "medium" ? "Mellem" : "Lav"}</td>
          <td>{suggestion.nextStep}</td><td>{suggestion.explanation}</td>
        </tr>)}
      </tbody></table></div>
    </section>
    <section className="card" style={{marginTop:18}}>
      <h2>Virksomhedsprofil og salgsindsigt (demo)</h2>
      <p className="muted">CVR: {demoProfile.cvr} · {demoProfile.name} · {demoProfile.industry} · {demoProfile.employees} ansatte (fiktivt).</p>
      <p className="muted">Årsrapport 2025 (fiktiv): Bruttofortjeneste {demoProfile.metrics.grossProfit?.value?.toLocaleString("da-DK")} kr. · Resultat {demoProfile.metrics.netProfit?.value?.toLocaleString("da-DK")} kr.</p>
      <p className="muted">Omsætning: ikke oplyst. Overskudsgrad kan derfor ikke beregnes.</p>
      {analyzePublicProfile(demoProfile).map(insight => <div key={insight.title} style={{marginTop:12}}>
        <strong>{insight.title}</strong><p>{insight.description}</p><p className="muted">Kilde: {insight.evidence}</p>
      </div>)}
      <p className="muted">Regnskabsimport og CRM-registrering afventer særskilt sikkerhedsverifikation. CVR-opslag vises kun i den autoriserede testvisning.</p>
    </section>
    <section className="card" style={{marginTop:18}}>
      <h2>Før adgang til rigtige data</h2>
      <p className="muted">Kræver sikker rolle- og ejerskabskontrol, dokumenterede regler for lead-lås og udløb, dobbeltregistrering, opt-out, auditlog samt beståede RLS-tests. Ingen eksterne AI-tjenester må modtage personoplysninger, før dette er godkendt.</p>
    </section>
  </main>;
}
