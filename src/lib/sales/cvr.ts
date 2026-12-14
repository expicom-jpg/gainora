import { canViewFounderDemo } from "@/lib/founder-demo";

type Env = Record<string, string | undefined>;
type Viewer = { id?: string | null; email_confirmed_at?: string | null };
type Row = { navn?: unknown; status?: unknown; registreringFra?: unknown; registreringTil?: unknown; virkningFra?: unknown; virkningTil?: unknown };
export type CvrLookupResult =
  | { kind: "found"; cvr: string; name: string; status: string | null }
  | { kind: "invalid" | "missing" | "unavailable" | "ambiguous" };

export function canLookupCvr(user: Viewer, env: Env = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.NEXT_PUBLIC_APP_ENV === "staging" &&
    env.REAL_CUSTOMER_DATA_READY === "false" && env.CVR_LOOKUP_ENABLED === "true" &&
    Boolean(env.CVR_API_KEY?.trim()) && canViewFounderDemo(user, env.GAINORA_FOUNDER_DEMO_USER_ID);
}

export function normalizeCvr(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^[1-9]\d{7}$/.test(trimmed) ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function intervalCurrent(from: unknown, to: unknown, now: number): boolean {
  if (typeof from !== "string" || !Number.isFinite(Date.parse(from)) || Date.parse(from) > now) return false;
  return to === null || (typeof to === "string" && Number.isFinite(Date.parse(to)) && Date.parse(to) > now);
}
export function parseCompany(payload: unknown, cvr: string, now = Date.now()): CvrLookupResult {
  if (!isRecord(payload) || (Array.isArray(payload.errors) && payload.errors.length > 0) ||
      !isRecord(payload.data) || !isRecord(payload.data.CVR_Virksomhed)) return { kind: "unavailable" };
  const connection = payload.data.CVR_Virksomhed;
  if (!Array.isArray(connection.nodes) || !isRecord(connection.pageInfo) ||
      connection.pageInfo.hasNextPage !== false) return { kind: "ambiguous" };
  const current = connection.nodes.filter(isRecord).filter((row: Row) =>
    intervalCurrent(row.registreringFra, row.registreringTil, now) &&
    intervalCurrent(row.virkningFra, row.virkningTil, now));
  if (!current.length) return { kind: "missing" };
  if (current.length !== 1) return { kind: "ambiguous" };
  const row = current[0];
  if (typeof row.navn !== "string" || !row.navn.trim() || row.navn.length > 500) return { kind: "unavailable" };
  return { kind: "found", cvr, name: row.navn, status: typeof row.status === "string" ? row.status.slice(0,100) : null };
}

// Only called in the authenticated server-rendered sales page. Never expose or log the API key.
export async function lookupCvr(value: unknown, key: string, fetcher: typeof fetch = fetch): Promise<CvrLookupResult> {
  const cvr = normalizeCvr(value);
  if (!cvr) return { kind: "invalid" };
  if (!key.trim()) return { kind: "unavailable" };
  const url = new URL("https://graphql.datafordeler.dk/CVR/v1");
  url.searchParams.set("apiKey", key.trim());
  const query = `query { CVR_Virksomhed(first: 50, where: { CVRNummer: { eq: ${Number(cvr)} } }) {
    pageInfo { hasNextPage }
    nodes { navn status registreringFra registreringTil virkningFra virkningTil }
  } }`;
  try {
    const response = await fetcher(url, { method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json"},
      body: JSON.stringify({query}), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(8000) });
    if (!response.ok) return { kind: "unavailable" };
    return parseCompany(await response.json(), cvr);
  } catch { return { kind: "unavailable" }; }
}
