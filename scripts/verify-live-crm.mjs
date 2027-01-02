// A live CRM deployment must never be published with a broken or mis-scoped key.
// Read-only checks; no secrets, seller identities, company records or backend errors are printed.
import { createClient } from "@supabase/supabase-js";
const env=process.env;
if(env.CRM_LIVE_ENABLED==="true"){
 try{
  const url=new URL(env.CRM_LIVE_DB_URL??"");
  const auth=new URL(env.NEXT_PUBLIC_SUPABASE_URL??"");
  const secret=env.CRM_LIVE_DB_SERVICE_KEY??"";
  const allow=(env.CRM_CAPTURE_ALLOWED_USER_IDS??"").split(",").map(x=>x.trim()).filter(Boolean);
  const origin=new URL(env.CRM_CAPTURE_ORIGIN??"");
  if(env.VERCEL_ENV!=="preview"||env.NEXT_PUBLIC_APP_ENV!=="staging"||env.REAL_CUSTOMER_DATA_READY!=="false")throw new Error("environment");
  if(!env.CVR_API_KEY?.trim())throw new Error("CVR credential");
  if(url.protocol!=="https:"||!url.hostname.endsWith(".supabase.co")||url.origin===auth.origin)throw new Error("database URL");
  if(!(secret.startsWith("sb_secret_")||secret.startsWith("eyJ")))throw new Error("secret format");
  if(allow.length!==2||new Set(allow).size!==2||allow.some(x=>!(/^[0-9a-f-]{36}$/i.test(x))))throw new Error("identity configuration");
  if(origin.protocol!=="https:"||!origin.hostname.endsWith(".vercel.app"))throw new Error("origin");
  const db=createClient(url.origin,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  let managers=0,sellers=0;
  for(const actor of allow){
    const opts=await db.rpc("crm_capture_sellers",{p_actor:actor});
    if(opts.error||!Array.isArray(opts.data)||!opts.data.some(x=>x.seller_id===actor)||opts.data.some(x=>!allow.includes(x.seller_id)))throw new Error("seller scope");
    if(opts.data.length===1)sellers++;else if(opts.data.length===2)managers++;else throw new Error("scope size");
    const leads=await db.rpc("crm_list_leads",{p_actor:actor});
    if(leads.error||!Array.isArray(leads.data))throw new Error("lead connection");
  }
  if(managers!==1||sellers!==1)throw new Error("role separation");
  const unknown="00000000-0000-0000-0000-000000000000";
  for(const rpc of ["crm_capture_sellers","crm_list_leads","crm_list_pilot_candidates"]){
    const denial=await db.rpc(rpc,{p_actor:unknown});
    if(denial.error||!Array.isArray(denial.data)||denial.data.length!==0)throw new Error("unknown actor");
  }
  console.log("CRM live verification passed: database reachable, seller scope and unknown-user denial verified (read-only).");
 }catch(error){
  const safe=["environment","CVR credential","database URL","secret format","identity configuration","origin","seller scope","scope size","lead connection","role separation","unknown actor"];
  console.error("CRM live verification failed at: "+(safe.includes(error?.message)?error.message:"connection or URL parsing")+". No customer records were created.");
  process.exit(1);
 }
}
