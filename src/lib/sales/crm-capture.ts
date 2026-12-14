import type { CvrLookupResult } from "./cvr";
type Env = Record<string,string|undefined>;
export type SellerOption = {id:string;name:string};
type Viewer = {id?:string|null;email_confirmed_at?:string|null};
type Config = {origin:string;url:string;key:string;allowed:Set<string>};
function hostedProject(value:string|undefined): URL|null {
  try {
    const u=new URL(value??"");
    return u.protocol==="https:" && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) && !u.port && !u.username && !u.password && !u.search && !u.hash && u.pathname==="/" ? u:null;
  } catch {return null;}
}
export function crmCaptureConfig(env:Env=process.env):Config|null {
  if(env.VERCEL_ENV!=="preview" || env.NEXT_PUBLIC_APP_ENV!=="staging" || env.REAL_CUSTOMER_DATA_READY!=="false" ||
     env.CRM_CAPTURE_ENABLED!=="true" || !env.CVR_API_KEY?.trim())return null;
  const testDb=hostedProject(env.CRM_CAPTURE_TEST_DB_URL), authDb=hostedProject(env.NEXT_PUBLIC_SUPABASE_URL);
  const key=env.CRM_CAPTURE_TEST_DB_SERVICE_KEY?.trim();
  if(!testDb || !authDb || testDb.origin===authDb.origin || !key ||
      !(key.startsWith("sb_secret_")||key.startsWith("eyJ"))) return null;
  const allowed=new Set((env.CRM_CAPTURE_ALLOWED_USER_IDS??"").split(",").map(x=>x.trim()).filter(Boolean));
  if(!allowed.size || allowed.size>2 || [...allowed].some(x=>!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x))))return null;
  try {
    const origin=new URL(env.CRM_CAPTURE_ORIGIN??"");
    if(origin.protocol!=="https:" || !origin.hostname.endsWith(".vercel.app") || origin.pathname!=="/" || origin.search||origin.hash||origin.username||origin.password||origin.port)return null;
    return {origin:origin.origin,url:testDb.origin,key,allowed};
  } catch{return null;}
}
export function canCaptureCrm(user:Viewer,config:Config|null):boolean {
  return !!(config && user.id && user.email_confirmed_at && config.allowed.has(user.id));
}
export function prepareCapture(result:CvrLookupResult) {
  if(result.kind!=="found"||result.status?.toLowerCase()!=="aktiv"||!result.profile)return null;
  const p=result.profile;
  return {p_cvr:result.cvr,p_name:result.name,p_retrieved_at:p.retrievedAt,p_snapshot:{
    companyForm:p.companyForm,started:p.started,ceased:p.ceased,address:p.address,city:p.city,
    municipality:p.municipality,branches:p.branches.map(b=>({code:b.code,label:b.label})),
    advertisingProtection:p.advertisingProtection,registerStatus:result.status
  }};
}
export const outcomes=["saved","already_saved","pilot_saved","already_pilot","unavailable","limit_reached","invalid","not_authorized"] as const;
export type CaptureOutcome=typeof outcomes[number];
export function readCaptureOutcome(value:unknown):CaptureOutcome|null {
  if(!Array.isArray(value)||value.length!==1)return null;
  const x=value[0];if(!x||typeof x!=="object"||typeof x.outcome!=="string")return null;
  return outcomes.find(o=>o===x.outcome)??null;
}
