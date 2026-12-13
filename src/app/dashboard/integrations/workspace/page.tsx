import { cookies } from "next/headers";
import Link from "next/link";
import { requirePageUser } from "@/lib/auth-page";
import { workspaceConfig, eligibleUser, readAccess, readAgenda, ACCESS_COOKIE } from "@/lib/workspace/google";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const formatTime = new Intl.DateTimeFormat("da-DK", { timeZone:"Europe/Copenhagen", dateStyle:"medium", timeStyle:"short" });
const formatDate = new Intl.DateTimeFormat("da-DK", { timeZone:"UTC", dateStyle:"medium" });
function eventDate(value:string,allDay:boolean){return (allDay?formatDate:formatTime).format(new Date(value));}

export default async function WorkspacePage({searchParams}:{searchParams:Promise<{connection?:string}>}) {
  const user = await requirePageUser();
  const config=workspaceConfig();
  const allowed=Boolean(config && eligibleUser(user,config));
  const cookieStore=await cookies();
  const token=config && allowed?readAccess(config,user,cookieStore.get(ACCESS_COOKIE)?.value):null;
  const agenda=config && token?await readAgenda(config,token):null;
  const connection=(await searchParams).connection;
  return <main className="page">
    <div className="eyebrow">Gainora · Workspace</div>
    <h1>Google Workspace</h1>
    <p className="lead">Se din egen Gainora-kalender og de godkendte fælles kalendere. Kun læseadgang, ingen automatisk mailafsendelse.</p>
    {!allowed?<section className="card"><h2>Integration afventer godkendelse</h2><p>Google-forbindelsen er ikke aktiveret for denne konto. Din almindelige Gainora-planlægning fungerer uafhængigt.</p></section>:
      <section className="card">
        <h2>{token?"Forbundet til Google":"Forbind din Gainora-konto"}</h2>
        {connection==="denied" && <p role="alert" className="notice">Forbindelsen blev ikke godkendt. Vælg den samme verificerede firmakonto som dit Gainora-login og prøv igen.</p>}
        <p className="muted">Kortvarig forbindelse. Du kan blive bedt om at forbinde igen, når sessionen udløber. Adgang til Google uden for denne session gemmes ikke.</p>
        <form method="post" action="/api/workspace/google/start"><button type="submit">{token?"Forbind igen":"Forbind Google Kalender"}</button></form>
        {token && <form method="post" action="/api/workspace/google/disconnect"><button type="submit">Afbryd Gainora-forbindelsen</button></form>}
      </section>}
    {agenda && <section className="card" style={{marginTop:18}}>
      <h2>De næste 7 dage – Google Kalender</h2>
      {agenda.unavailable.length>0 && <p role="alert" className="notice">Kunne ikke hente: {agenda.unavailable.join(", ")}. Kontrollér adgang eller forbind igen.</p>}
      {agenda.limited && <p className="muted">Visningen er begrænset til 50 aftaler pr. kalender. Brug Google Kalender til den fulde liste.</p>}
      {agenda.events.length? <ul className="planner-items">{agenda.events.map(event=><li key={event.key} className="planner-item">
        <strong>{event.title}</strong><small className="muted">{event.calendar} · {eventDate(event.start,event.allDay)}{event.allDay?" · Hele dagen":""}</small>
      </li>)}</ul>:<p className="muted">Ingen hentede aftaler i perioden.</p>}
    </section>}
    <section className="card" style={{marginTop:18}}><h2>Arbejdsredskaber</h2><p className="muted">Gmail og Drive åbnes direkte i Google. API-integration er endnu ikke aktiveret.</p>
      <p><a href="https://mail.google.com/" target="_blank" rel="noopener noreferrer">Åbn Gmail</a> · <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">Åbn Google Kalender</a> · <a href="https://drive.google.com/" target="_blank" rel="noopener noreferrer">Åbn Google Drev</a></p>
      <p><Link href="/dashboard/planner">Tilbage til mit arbejdsbord</Link></p>
    </section>
  </main>;
}
