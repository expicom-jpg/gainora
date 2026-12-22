"use client";

import { useActionState, useState } from "react";
import { addItem, changeItem } from "./actions";

export function PlannerForm({ today, lastDay }: { today: string; lastDay: string }) {
  const [message, action, pending] = useActionState(addItem, "");
  const [kind, setKind] = useState("task");

  return <form className="form-grid" action={action}>
    <label className="field">
      Type
      <select name="kind" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="task">Opgave</option>
        <option value="appointment">Aftale</option>
      </select>
    </label>
    <label className="field">Titel <input name="title" required maxLength={160} /></label>
    <label className="field">Dato <input name="date" type="date" defaultValue={today} min={today} max={lastDay} required /></label>
    {kind === "appointment" && <label className="field">Tidspunkt <input name="time" type="time" /></label>}
    <label className="planner-checkbox"><input name="priority" type="checkbox" /> Høj prioritet</label>
    <button disabled={pending}>Gem</button>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function PlannerItemAction({ id, intent, label }: { id: string; intent: string; label: string }) {
  const [message, action, pending] = useActionState(changeItem.bind(null, id, intent), "");
  return <form action={action}>
    <button className="secondary" disabled={pending}>{label}</button>
    {message && message !== "Gemt." && <p role="status">{message}</p>}
  </form>;
}
