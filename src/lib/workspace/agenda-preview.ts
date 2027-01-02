import type { AgendaEvent } from "./google";

type Agenda = {events: AgendaEvent[]; unavailable: string[]; limited: boolean};
const dateTime = new Intl.DateTimeFormat("da-DK", {timeZone:"Europe/Copenhagen", dateStyle:"medium", timeStyle:"short"});
const dateOnly = new Intl.DateTimeFormat("da-DK", {timeZone:"UTC", dateStyle:"medium"});
export function formatAgendaStart(event: Pick<AgendaEvent, "allDay" | "start">) {
  return (event.allDay ? dateOnly : dateTime).format(new Date(event.start));
}
export function previewAgenda(agenda: Agenda) {
  const events = agenda.events.slice(0,5);
  return {events, remaining: Math.max(0, agenda.events.length - events.length), unavailable: agenda.unavailable, limited: agenda.limited};
}
