import { canViewFounderDemo } from "@/lib/founder-demo";

type Env = Record<string, string | undefined>;
type Viewer = { id?: string | null; email_confirmed_at?: string | null };
type FailureCode = "AUTH" | "HTTP" | "GRAPHQL" | "SCHEMA" | "NETWORK" | "CONFIG";
export type CvrLookupResult =
  | { kind: "found"; cvr: string; name: string; status: string | null }
  | { kind: "invalid" | "missing" | "ambiguous" }
  | { kind: "unavailable"; code: FailureCode };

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
function getName(row: Record<string,unknown>): string | null {
  const units = row.id_CVR_CVREnhed_id_ref;
  if (!isRecord(units) || !Array.isArray(units.nodes) || !isRecord(units.pageInfo) || units.pageInfo.hasNextPage !== false || units.nodes.length !== 1) return null;
  const unit = units.nodes[0];
  if (!isRecord(unit)) return null;
  const name = unit.id_CVR_Navn_CVREnhedsId_ref;
  if (!isRecord(name) || typeof name.vaerdi !== "string" || !name.vaerdi.trim() || name.vaerdi.length > 500) return null;
  return name.vaerdi;
}
export function parseCompany(payload: unknown, cvr: string): CvrLookupResult {
  if (!isRecord(payload)) return {kind:"unavailable",code:"SCHEMA"};
  if (Array.isArray(payload.errors) && payload.errors.length) return {kind:"unavailable",code:"GRAPHQL"};
  if (!isRecord(payload.data) || !isRecord(payload.data.CVR_Virksomhed)) return {kind:"unavailable",code:"SCHEMA"};
  const connection = payload.data.CVR_Virksomhed;
  if (!Array.isArray(connection.nodes) || !isRecord(connection.pageInfo) ||
      connection.pageInfo.hasNextPage !== false) return {kind:"ambiguous"};
  if (!connection.nodes.length) return {kind:"missing"};
  if (connection.nodes.length !== 1) return {kind:"ambiguous"};
  const row=connection.nodes[0];
  if (!isRecord(row) || String(row.CVRNummer)!==cvr) return {kind:"unavailable",code:"SCHEMA"};
  const name=getName(row);
  if (!name) return {kind:"unavailable",code:"SCHEMA"};
  return {kind:"found",cvr,name,status:typeof row.status==="string" ? row.status.slice(0,100):null};
}
// Only called in the authenticated server-rendered sales page. Never expose or log the API key.
export async function lookupCvr(value: unknown, key: string, fetcher: typeof fetch = fetch): Promise<CvrLookupResult> {
  const cvr = normalizeCvr(value);
  if (!cvr) return { kind: "invalid" };
  if (!key.trim()) return { kind: "unavailable",code:"CONFIG" };
  const url = new URL("https://graphql.datafordeler.dk/flexibleCurrent/v2");
  url.searchParams.set("apiKey", key.trim());
  const now=new Date().toISOString();
  const query = `query { CVR_Virksomhed(first: 2, virkningstid: "${now}", where: { CVRNummer: { eq: ${Number(cvr)} } }) {
    pageInfo { hasNextPage }
    nodes { CVRNummer status id_CVR_CVREnhed_id_ref(first: 2) {
      pageInfo { hasNextPage }
      nodes { id_CVR_Navn_CVREnhedsId_ref { vaerdi } }
    } }
  } }`;
  try {
    const response = await fetcher(url, { method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json"},
      body: JSON.stringify({query}), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(8000) });
    if (!response.ok) return {kind:"unavailable",code:response.status===401 || response.status===403 ? "AUTH" : "HTTP"};
    return parseCompany(await response.json(), cvr);
  } catch { return {kind:"unavailable",code:"NETWORK"}; }
}
