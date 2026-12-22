import { canViewFounderDemo } from "@/lib/founder-demo";
import {canViewSalesDemo} from "@/lib/sales-demo";

type Env = Record<string, string | undefined>;
type Viewer = { id?: string | null; email?:string|null;email_confirmed_at?: string | null };
type FailureCode = "AUTH" | "HTTP" | "GRAPHQL" | "SCHEMA" | "NETWORK" | "CONFIG";
export type CvrProfile = { companyForm: string | null; started: string | null; ceased: string | null; address: string | null; city: string | null; municipality: string | null; branches: {code:string|null;label:string|null}[]; advertisingProtection: "protected" | "unprotected" | "unknown"; retrievedAt: string };
export type CvrLookupResult =
  | { kind: "found"; cvr: string; name: string; status: string | null; profile?: CvrProfile }
  | { kind: "invalid" | "missing" | "ambiguous" }
  | { kind: "unavailable"; code: FailureCode };

export function canLookupCvr(user: Viewer, env: Env = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.NEXT_PUBLIC_APP_ENV === "staging" &&
    env.REAL_CUSTOMER_DATA_READY === "false" && env.CVR_LOOKUP_ENABLED === "true" &&
    Boolean(env.CVR_API_KEY?.trim()) && (canViewFounderDemo(user, env.GAINORA_FOUNDER_DEMO_USER_ID)||canViewSalesDemo(user,env));
}

export function normalizeCvr(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^[1-9]\d{7}$/.test(trimmed) ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function getUnit(row: Record<string,unknown>): Record<string,unknown> | null {
  const units = row.id_CVR_CVREnhed_id_ref;
  if (!isRecord(units) || !Array.isArray(units.nodes) || !isRecord(units.pageInfo) || units.pageInfo.hasNextPage !== false || units.nodes.length !== 1) return null;
  const unit = units.nodes[0];
  if (!isRecord(unit)) return null;
  return unit;
}
function getName(row: Record<string,unknown>): string | null {
  const unit=getUnit(row);
  if(!unit) return null;
  const name = unit.id_CVR_Navn_CVREnhedsId_ref;
  if (!isRecord(name) || typeof name.vaerdi !== "string" || !name.vaerdi.trim() || name.vaerdi.length > 500) return null;
  return name.vaerdi;
}
function safeText(v:unknown): string|null { return typeof v==="string" && v.trim() && v.length<=500 ? v.trim() : null; }
function codeText(v:unknown):string|null { return typeof v==="number" && Number.isSafeInteger(v) ? String(v) : safeText(v); }
function safeDate(v:unknown):string|null { return typeof v==="string" && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v) && Number.isFinite(Date.parse(v)) ? v.slice(0,10) : null; }
function completeNodes(v:unknown):Record<string,unknown>[] {
  if(!isRecord(v) || !isRecord(v.pageInfo) || v.pageInfo.hasNextPage!==false || !Array.isArray(v.nodes) || !v.nodes.every(isRecord)) return [];
  return v.nodes;
}
function mapProfile(row:Record<string,unknown>, retrievedAt:string):CvrProfile|undefined {
  const unit=getUnit(row);
  if(!unit || !("id_CVR_Branche_CVREnhedsId_ref" in unit)) return undefined;
  const form=row.id_CVR_Virksomhedsform_CVREnhedsId_ref;
  const protection=unit.id_CVR_Reklamebeskyttelse_CVREnhedsId_ref;
  const value=isRecord(protection) ? protection.vaerdi:null;
  const advertisingProtection = value===true || value==="true" ? "protected" : value===false || value==="false" ? "unprotected" : "unknown";
  const addresses=completeNodes(unit.id_CVR_Adressering_CVREnhedsId_ref);
  const a=addresses.length===1 ? addresses[0]:null;
  const address=a ? [safeText(a.CVRAdresse_vejnavn),codeText(a.CVRAdresse_husnummerFra)].filter(Boolean).join(" ") || null : null;
  const city=a ? [codeText(a.CVRAdresse_postnummer),safeText(a.CVRAdresse_postdistrikt)].filter(Boolean).join(" ") || null : null;
  const branches=completeNodes(unit.id_CVR_Branche_CVREnhedsId_ref).slice(0,10).map(b=>({code:codeText(b.vaerdi),label:safeText(b.vaerdiTekst)})).filter(b=>b.code||b.label);
  return {companyForm:isRecord(form)?safeText(form.vaerdiTekst):null,started:safeDate(row.virksomhedStartdato),ceased:safeDate(row.virksomhedOphoersdato),address,city,municipality:a?safeText(a.CVRAdresse_kommunenavn):null,branches,advertisingProtection,retrievedAt};
}
export function parseCompany(payload: unknown, cvr: string, retrievedAt = new Date().toISOString()): CvrLookupResult {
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
  const profile=mapProfile(row,retrievedAt);
  return {kind:"found",cvr,name,status:typeof row.status==="string" ? row.status.slice(0,100):null,...(profile?{profile}:{})};
}
// Only called in the authenticated server-rendered sales page. Never expose or log the API key.
export async function lookupCvr(value: unknown, key: string, fetcher: typeof fetch = fetch): Promise<CvrLookupResult> {
  const validated = normalizeCvr(value);
  if (!validated) return { kind: "invalid" };
  const cvr: string = validated;
  if (!key.trim()) return { kind: "unavailable",code:"CONFIG" };
  const url = new URL("https://graphql.datafordeler.dk/flexibleCurrent/v2");
  url.searchParams.set("apiKey", key.trim());
  const now=new Date().toISOString();
  const baseQuery = `query { CVR_Virksomhed(first: 2, virkningstid: "${now}", where: { CVRNummer: { eq: ${Number(cvr)} } }) {
    pageInfo { hasNextPage }
    nodes { CVRNummer status id_CVR_CVREnhed_id_ref(first: 2) {
      pageInfo { hasNextPage }
      nodes { id_CVR_Navn_CVREnhedsId_ref { vaerdi } }
    } }
  } }`;
  const enrichedQuery = baseQuery.replace("nodes { CVRNummer status", "nodes { CVRNummer status virksomhedStartdato virksomhedOphoersdato id_CVR_Virksomhedsform_CVREnhedsId_ref { vaerdiTekst }").replace("nodes { id_CVR_Navn_CVREnhedsId_ref { vaerdi } }", `nodes { id_CVR_Navn_CVREnhedsId_ref { vaerdi } id_CVR_Reklamebeskyttelse_CVREnhedsId_ref { vaerdi } id_CVR_Adressering_CVREnhedsId_ref(first: 3, where: { AdresseringAnvendelse: { eq: "beliggenhedsadresse" } }) { pageInfo { hasNextPage } nodes { CVRAdresse_vejnavn CVRAdresse_husnummerFra CVRAdresse_postnummer CVRAdresse_postdistrikt CVRAdresse_kommunenavn } } id_CVR_Branche_CVREnhedsId_ref(first: 10, where: { sekvens: { in: [0, 1, 2, 3] } }) { pageInfo { hasNextPage } nodes { vaerdi vaerdiTekst } } }`);
  async function run(query:string):Promise<CvrLookupResult> {
  try {
    const response = await fetcher(url, { method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json"},
      body: JSON.stringify({query}), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(8000) });
    if (!response.ok) return {kind:"unavailable",code:response.status===401 || response.status===403 ? "AUTH" : response.status===400 ? "GRAPHQL" : "HTTP"};
    return parseCompany(await response.json(), cvr, now);
  } catch { return {kind:"unavailable",code:"NETWORK"}; }
  }
  const enriched=await run(enrichedQuery);
  // Preserve working lookup if an optional field is unsupported. Never retry auth or network failures.
  if(enriched.kind==="unavailable" && (enriched.code==="GRAPHQL" || enriched.code==="SCHEMA")) return run(baseQuery);
  return enriched;
}
