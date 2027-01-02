// Fixed destinations only; no supplied URL is ever used as a redirect.
export type WorkbenchLoginTarget = "workbench-sales" | "workbench-founder";
export function workbenchLoginTarget(view: unknown): WorkbenchLoginTarget {
  return view === "founder" ? "workbench-founder" : "workbench-sales";
}
export function loginDestination(search: string): string {
  const values = new URLSearchParams(search).getAll("next");
  if (values.length !== 1) return "/dashboard";
  switch (values[0]) {
    case "workbench-sales": return "/workbench-preview?view=sales";
    case "workbench-founder": return "/workbench-preview?view=founder";
    default: return "/dashboard";
  }
}
