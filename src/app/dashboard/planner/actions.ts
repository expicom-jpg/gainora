"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { plannerDays } from "./dates";
import { requirePageUser } from "@/lib/auth-page";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const itemSchema = z.object({
  title: z.string().trim().min(1).max(160),
  kind: z.enum(["task", "appointment"]),
  due_on: z.iso.date(),
  starts_at: z.union([z.literal(""), z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)]),
  priority: z.boolean()
});

export async function addItem(_previous: string, form: FormData) {
  await requirePageUser();
  const item = itemSchema.safeParse({
    title: form.get("title"),
    kind: form.get("kind"),
    due_on: form.get("date"),
    starts_at: form.get("time") ?? "",
    priority: form.get("priority") === "on"
  });
  if (!item.success) return "Udfyld titel, dato og eventuelt tidspunkt.";

  const days = plannerDays();
  if (item.data.due_on < days[0].date || item.data.due_on > days[6].date) {
    return "Vælg en dato i den viste uge.";
  }
  const db = await createSupabaseServerClient();
  const { error } = await db.from("personal_planner_items").insert({
    ...item.data,
    starts_at: item.data.kind === "appointment" ? item.data.starts_at || null : null
  });
  if (error) return "Kunne ikke gemme. Prøv igen.";
  revalidatePath("/dashboard/planner");
  return "Gemt.";
}

export async function changeItem(id: string, intent: string, _previous: string) {
  const user = await requirePageUser();
  if (!z.uuid().safeParse(id).success || !["complete", "reopen", "delete"].includes(intent)) {
    return "Handlingen er ugyldig.";
  }

  const db = await createSupabaseServerClient();
  const items = db.from("personal_planner_items");
  const mutation = intent === "delete"
    ? items.delete()
    : items.update({ completed: intent === "complete" });
  const { error, data } = await mutation.eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
  if (error || !data) return "Punktet kunne ikke opdateres.";
  revalidatePath("/dashboard/planner");
  return "Gemt.";
}
