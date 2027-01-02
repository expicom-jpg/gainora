import Link from "next/link";
import type { LeadSignal } from "@/lib/sales/workbench";

import { canLookupCvr, lookupCvr } from "@/lib/sales/cvr";
import { canCaptureCrm, crmCaptureConfig } from "@/lib/sales/crm-capture";
import CrmCaptureButton from "./crm-capture-button";
import { getCrmSellerOptions,getCrmLeads,getCrmCompanyCard } from "@/lib/sales/crm-sellers-server";
import CompanyCardForm from './company-card-form';
import {validLeadId} from '@/lib/sales/crm-company-card';
import { requirePageUser } from "@/lib/auth-page";
import WorkspaceOverview from "../workspace-overview";

export const dynamic = "force-dynamic";

const labels: Record<LeadSignal["stage"], string> = {
  new: "Ny", qualified: "Kvalificeret", audit: "Profit Audit",
  offered: "Tilbud", won: "Kunde", lost: "Afsluttet"
};

export default async function SalesWorkbenchPage({searchParams}: {searchParams: Promise<{cvr?: string | string[];company?:string|string[];companyCvr?:string|string[]}>}) {
  const user = await requirePageUser();
  const cvrAvailable=canLookupCvr(user);
  const captureAllowed=canCaptureCrm(user,crmCaptureConfig());
  const crmSellers=captureAllowed?await getCrmSellerOptions(user):[];
  const leads=captureAllowed?await getCrmLeads(user):null;
  const pilots=leads?.filter(p=>p.pilot)??null;
  const {cvr,company,companyCvr}=await searchParams;
  const selected=validLeadId(company)?leads?.find(l=>l.lead_id===company):company===undefined&&typeof companyCvr==='string'&&/^[1-9][0-9]{7}$/.test(companyCvr)?leads?.find(l=>l.cvr_number===companyCvr):undefined;
  const card=selected?await getCrmCompanyCard(user,selected.lead_id):null;
  const result=cvrAvailable && cvr!==undefined ? await lookupCvr(cvr,process.env.CVR_API_KEY!) : null;
  const foundLead=result?.kind==='found'?leads?.find(l=>l.cvr_number===result.cvr):undefined;
  const companyHref=(id:string)=>`/dashboard/sales?company=${encodeURIComponent(id)}#company-card`;
  return <main className="page">
    <div className="eyebrow">Gainora · Sales Workspace</div>
    <h1>Mortens salgsarbejdsbord</h1>
    <p className="lead">Arbejdsbord til reelle kundeemner, pilotforløb og salgsopfølgning. Ingen fiktive virksomheder eller konverteringstal.</p>
    <div className="notice">{captureAllowed?"CRM til internt salgsarbejde: gem verificerede virksomhedsprofiler. Ingen automatisk kontakt eller adgang til kundens regnskab.":"CRM-adgang og sælgertilknytning er endnu ikke frigivet. Offentlige CVR-opslag vises særskilt, uden lagring. Ingen udsendelse af beskeder eller ændringer til leads."}</div>
    <WorkspaceOverview user={user} />
    <section className="card" style={{marginTop:18}}>
      <h2>Økonomisk rådgivning og Profit Audit</h2>
      <p className="muted">Økonomisk analyse er endnu begrænset til lokal test med anonymiserede data. CVR-opslag er ikke i sig selv økonomisk dokumentation.</p>
      <div className="actions"><Link className="btn secondary" href="/dashboard/imports/new#financial-csv">Økonomisk import</Link><Link className="btn" href="/dashboard/imports/new#financial-csv">Kør lokal Profit Audit</Link><Link className="btn secondary" href="/dashboard/opportunities">Se muligheder</Link></div>
    </section>
    {cvrAvailable && <section className="card" style={{marginTop:18}}>
      <h2>Live CVR-opslag</h2><p className="muted">Slå en offentlig virksomhed op via Datafordeleren. Gem kun bekræftede virksomhedsemner; ingen ejerpersoner, fuld adresse eller regnskabstal gemmes.</p>
      <form method="get" action="/dashboard/sales"><label htmlFor="cvr">CVR-nummer (8 cifre)</label> <input id="cvr" name="cvr" inputMode="numeric" pattern="[1-9][0-9]{7}" maxLength={8} required defaultValue={typeof cvr==="string" ? cvr.slice(0,8) : ""}/> <button type="submit">Slå op</button></form>
      {result && <div role="status" style={{marginTop:12}}>{result.kind==="found" ? <><details open={!!foundLead}><summary style={{cursor:'pointer',fontWeight:700}}>{result.name} – åbn virksomhed</summary><p>CVR: {result.cvr} · Registerstatus: {result.status ?? "Ikke oplyst"}</p><p className="muted">Kilde: Datafordeleren · CVR, aktuelt opslag.</p>
      {foundLead?<Link className="btn secondary" href={companyHref(foundLead.lead_id)}>Åbn virksomhedskort</Link>:null}
      {result.profile ? <div style={{marginTop:12}}><h3>Virksomhedsprofil</h3>
        <dl><dt>Virksomhedsform</dt><dd>{result.profile.companyForm ?? "Ikke oplyst"}</dd><dt>Startdato</dt><dd>{result.profile.started ?? "Ikke oplyst"}</dd>{result.profile.ceased && <><dt>Ophørsdato</dt><dd>{result.profile.ceased}</dd></>}
        <dt>Virksomhedsadresse</dt><dd>{[result.profile.address,result.profile.city,result.profile.municipality].filter(Boolean).join(" · ") || "Ikke oplyst"}</dd>
        <dt>Brancher</dt><dd>{result.profile.branches.length ? result.profile.branches.map((b,i)=><div key={i}>{[b.code,b.label].filter(Boolean).join(" · ")}</div>) : "Ikke oplyst"}</dd>
        <dt>Reklamebeskyttelse</dt><dd>{result.profile.advertisingProtection==="protected" ? "Reklamebeskyttet – CVR-kontaktdata må ikke bruges til markedsføring" : result.profile.advertisingProtection==="unprotected" ? "Ikke reklamebeskyttet i CVR – kontaktgrundlag skal stadig kontrolleres" : "Ukendt – kontakt må ikke baseres på dette opslag"}</dd>
        <dt>Hentet</dt><dd>{new Date(result.profile.retrievedAt).toLocaleString("da-DK",{timeZone:"Europe/Copenhagen"})}</dd></dl>
        <p className="muted">Ingen automatisk kontakt, ejerpersoner eller regnskabsdata.</p><CrmCaptureButton key={result.cvr} cvr={result.cvr} enabled={captureAllowed && crmSellers.length>0 && result.status?.toLowerCase()==="aktiv"} sellers={crmSellers}/></div> : <p className="muted">Udvidede registerfelter er ikke tilgængelige i dette opslag.</p>}</details></> : result.kind==="invalid" ? "Indtast et gyldigt CVR-nummer." : result.kind==="missing" ? "Ingen aktuel virksomhed fundet." : result.kind==="ambiguous" ? "Registerdata kunne ikke entydigt identificeres." : result.kind==="unavailable" ? "CVR-opslaget kunne ikke gennemføres. Testkode: " + result.code : "CVR-opslaget kunne ikke gennemføres."}</div>}
    </section>}
    {(company!==undefined||companyCvr!==undefined)&&<section className="card" style={{marginTop:18}} id="company-card">
      {selected?<><div className="eyebrow">Virksomhedskort</div><h2>{selected.company_name}</h2><p>CVR {selected.cvr_number} · {selected.seller_name} · {labels[selected.lead_status as LeadSignal['stage']]??'Ukendt'}</p><p>Pilotemne: {selected.pilot?'Ja':'Nej'}</p>
        {card?<CompanyCardForm key={selected.lead_id+':'+card.revision} leadId={selected.lead_id} initial={card}/>:<p className="notice">Redigering afventer godkendt syntetisk CRM-miljø. Ingen oplysninger kan gemmes her endnu.</p>}
      </>:<p className="notice">Virksomhedskortet er ikke tilgængeligt.</p>}
      <Link href="/dashboard/sales#pipeline">Tilbage til pipeline</Link>
    </section>}
    <section className="card" style={{marginTop:18}} id="pilotkunder">
      <h2>Pilotkunder · kandidater</h2><p className="muted">Mål: fem virksomheder til pilotforløb. Find en virksomhed via CVR, vælg ansvarlig sælger og gem som pilotemne. Registrering er ikke accept af pilotvilkår eller adgang til økonomiske data.</p>
      {pilots===null?<p className="notice">Pilotregistrering afventer isoleret CRM-forbindelse og verificeret sælgeradgang. Ingen virkelige pilotemner gemmes endnu.</p>:<><p><strong>{pilots.length}</strong> registrerede pilotemner · mål 5 (ikke antal accepterede pilotkunder)</p>{pilots.length>0?<div className="table-wrap"><table className="table"><thead><tr><th>Virksomhed</th><th>CVR</th><th>Ansvarlig</th><th>Salgsfase</th></tr></thead><tbody>{pilots.map(p=><tr key={p.lead_id}><td><Link href={companyHref(p.lead_id)} style={{textDecoration:'underline'}}>{p.company_name}</Link></td><td>{p.cvr_number}</td><td>{p.seller_name}</td><td>{labels[p.lead_status as LeadSignal["stage"]]??"Ukendt"}</td></tr>)}</tbody></table></div>:<p>Ingen registrerede pilotemner i CRM.</p>}</>}
    </section>
    <section className="card" style={{marginTop:18}} id="pipeline"><h2>Pipeline</h2>{leads===null?<p className="notice">CRM-forbindelsen er ikke tilgængelig.</p>:leads.length===0?<p>Ingen registrerede virksomheder endnu.</p>:<div className="table-wrap"><table className="table"><thead><tr><th>Virksomhed</th><th>CVR</th><th>Ansvarlig</th><th>Fase</th><th>Pilotemne</th></tr></thead><tbody>{leads.map(p=><tr key={p.lead_id}><td><Link href={companyHref(p.lead_id)} style={{textDecoration:'underline'}}>{p.company_name}</Link></td><td>{p.cvr_number}</td><td>{p.seller_name}</td><td>{labels[p.lead_status as LeadSignal["stage"]]??"Ukendt"}</td><td>{p.pilot?"Ja":"Nej"}</td></tr>)}</tbody></table></div>}</section>
    <section className="card" style={{marginTop:18}}>
      <h2>Før adgang til kundens økonomiske data</h2>
      <p className="muted">Kræver sikker rolle- og ejerskabskontrol, dokumenterede regler for lead-lås og udløb, dobbeltregistrering, opt-out, auditlog samt beståede RLS-tests. Ingen eksterne AI-tjenester må modtage personoplysninger, før dette er godkendt.</p>
    </section>
  </main>;
}
