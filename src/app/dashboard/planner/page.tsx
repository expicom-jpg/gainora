import WorkspaceOverview from "../workspace-overview";
import { requirePageUser } from "@/lib/auth-page";
import type { Database } from "@/lib/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { plannerDays } from "./dates";
import { PlannerForm, PlannerItemAction } from "./planner-form";
import PlannerDemo from "./planner-demo";

type Item = Database["public"]["Tables"]["personal_planner_items"]["Row"];

function PlannerItem({ item }: { item: Item }) {
  return <li className="planner-item">
    <strong>{item.title}</strong>
    <small className="muted">
      {item.kind === "appointment" ? "Aftale" : "Opgave"}
      {item.starts_at && ` · ${item.starts_at.slice(0, 5)}`}
      {item.priority && " · Høj prioritet"}
      {item.completed && " · Færdig"}
    </small>
    <div className="planner-actions">
      {item.kind === "task" && <PlannerItemAction
        id={item.id}
        intent={item.completed ? "reopen" : "complete"}
        label={item.completed ? "Genåbn" : "Markér færdig"}
      />}
      <PlannerItemAction id={item.id} intent="delete" label="Fjern" />
    </div>
  </li>;
}

export default async function PlannerPage() {
  const user = await requirePageUser();
  const days = plannerDays();
  const today = days[0].date;
  const lastDay = days[6].date;

  const db = await createSupabaseServerClient();
  const { data, error } = await db.from("personal_planner_items").select("*")
    .eq("user_id", user.id)
    .lte("due_on", lastDay)
    .or(`due_on.gte.${today},and(kind.eq.task,completed.eq.false)`)
    .order("due_on")
    .order("completed")
    .order("priority", { ascending: false })
    .order("starts_at", { nullsFirst: false })
    .order("created_at");

  const items = data ?? [];
  const overdue = items.filter(item => item.due_on < today);

  return <main className="page">
    <h1>Mit arbejdsbord</h1>
    <p className="lead">Dine opgaver og aftaler i dansk tid. Lokale opgaver og aftaler ændrer ikke Google Kalender.</p>
    <WorkspaceOverview user={user} />
    {error ? (process.env.VERCEL_ENV === "preview" ? <PlannerDemo days={days} /> : <p role="alert" className="notice">Planen kunne ikke hentes. Prøv at genindlæse siden.</p>) :
      <div className="planner-grid">
        <div className="planner-days">
          {overdue.length > 0 && <section className="card">
            <h2>Overskredne opgaver</h2>
            <ul className="planner-items">{overdue.map(item => <PlannerItem key={item.id} item={item} />)}</ul>
          </section>}
          {days.map((day, index) => {
            const dayItems = items.filter(item => item.due_on === day.date);
            return <section className="card" key={day.date}>
              <h2>{index === 0 ? "I dag · " : ""}{day.label}</h2>
              {dayItems.length > 0
                ? <ul className="planner-items">{dayItems.map(item => <PlannerItem key={item.id} item={item} />)}</ul>
                : <p className="muted">Ingen punkter</p>}
            </section>;
          })}
        </div>
        <section className="card">
          <h2>Tilføj et punkt</h2>
          <PlannerForm today={today} lastDay={lastDay} />
        </section>
      </div>}
  </main>;
}
