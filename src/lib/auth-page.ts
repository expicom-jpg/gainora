import type { WorkbenchLoginTarget } from "@/lib/login-destination";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function requirePageUser(next?: WorkbenchLoginTarget) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect(next === "workbench-sales" || next === "workbench-founder" || next === "workbench-default" ? "/login?next=" + next : "/login");
  }

  return user;
}
