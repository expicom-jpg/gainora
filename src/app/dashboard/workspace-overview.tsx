import "server-only";
import { cookies } from "next/headers";
import Link from "next/link";
import { requirePageUser } from "@/lib/auth-page";
import { workspaceConfig, eligibleUser, readAccess, readAgenda, ACCESS_COOKIE, GMAIL_ACCESS_COOKIE } from "@/lib/workspace/google";
import { previewAgenda, formatAgendaStart } from "@/lib/workspace/agenda-preview";

type User = Awaited<ReturnType<typeof requirePageUser>>;

// The verified current user, never a selected salesperson or organization,
// determines the Google session. No token is passed to a client component.
export default async function WorkspaceOverview({user}: {user: User}) {
  const config = workspaceConfig();
  const allowed = config && eligibleUser(user, config);
  const store = allowed ? await cookies() : null;
  const calendarToken = config && allowed ? readAccess(config, user, store?.get(ACCESS_COOKIE)?.value) : null;
  const gmailToken = config && allowed && config.gmailEnabled ? readAccess(config, user, store?.get(GMAIL_ACCESS_COOKIE)?.value, Date.now(), "gmail") : null;
  const agenda = config && calendarToken ? await readAgenda(config, calendarToken) : null;
  const preview = agenda ? previewAgenda(agenda) : null;
  return <section className="card" style={{marginTop:18, marginBottom:18}} aria-label="Mit Google Workspace">
    <div className="eyebrow">Mit Google Workspace</div>
    <h2>Kalender og kundekontakt</h2>
    <p className="muted">{allowed ? (calendarToken ? "Kalenderforbindelse aktiv for din egen konto." : "Forbind din egen Gainora-konto for at se dine Google-aftaler.") : "Google-forbindelse afventer godkendelse. Mailskabeloner kan stadig kopieres."}</p>
    {preview && <>
      <h3>Næste aftaler · 7 dage</h3>
      {preview.unavailable.length > 0 && <p role="status" className="notice">Kunne ikke hente: {preview.unavailable.join(", ")}. Forbind igen eller kontrollér kalenderadgangen.</p>}
      {preview.limited && <p className="muted">Resultatet fra Google er begrænset; se den fulde kalender i Google.</p>}
      {preview.events.length > 0 ? <ul className="planner-items">{preview.events.map(event => <li className="planner-item" key={event.key}>
        <strong>{event.title}</strong><small className="muted">{event.calendar} · {formatAgendaStart(event)}{event.allDay ? " · Hele dagen" : ""}</small>
      </li>)}</ul> : <p className="muted">{preview.unavailable.length ? "Ingen aftaler hentet. Kalenderens indhold kan ikke bekræftes." : "Ingen aftaler i den viste periode."}</p>}
      {preview.remaining > 0 && <p className="muted">+ {preview.remaining} yderligere hentede aftaler.</p>}
    </>}
    <p className="muted">Gmail: {gmailToken ? "Forbundet til oprettelse af kladder" : "Kopiér skabeloner; direkte kladder kræver separat forbindelse"}. Ingen mails sendes fra Gainora.</p>
    <div className="actions">
      <Link className="btn secondary" href="/dashboard/integrations/workspace">Kalender og forbindelser</Link>
      <Link className="btn" href="/dashboard/integrations/workspace#sales-drafts">Klargør kundemail</Link>
      <a className="btn secondary" href="https://drive.google.com/" target="_blank" rel="noopener noreferrer">Åbn Google Drev</a>
    </div>
  </section>;
}
