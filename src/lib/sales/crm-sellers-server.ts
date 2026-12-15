import { createClient } from "@supabase/supabase-js";
import {crmCaptureConfig,canCaptureCrm} from "./crm-capture";
import type {SellerOption} from "./crm-capture";
export async function getCrmSellerOptions(user:{id:string;email_confirmed_at?:string|null}):Promise<SellerOption[]>{
  const cfg=crmCaptureConfig();
  if(!cfg||!canCaptureCrm(user,cfg))return [];
  try{
    const db=createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const r=await db.rpc("crm_capture_sellers",{p_actor:user.id});
    if(r.error || !Array.isArray(r.data))return [];
    return r.data.filter((v:unknown):v is {seller_id:string;seller_name:string}=>!!v && typeof v==="object" && "seller_id" in v && typeof v.seller_id==="string" && /^[0-9a-f-]{36}$/i.test(v.seller_id) && "seller_name" in v && typeof v.seller_name==="string" && v.seller_name.length>0 && v.seller_name.length<=160).slice(0,100).map(v=>({id:v.seller_id,name:v.seller_name}));
  }catch{return [];}
}

export type CrmLead={lead_id:string;company_name:string;cvr_number:string;seller_name:string;lead_status:string;registered_at:string;pilot:boolean};
export async function getCrmLeads(user:{id:string;email_confirmed_at?:string|null}):Promise<CrmLead[]|null>{
 const cfg=crmCaptureConfig();if(!cfg||!canCaptureCrm(user,cfg))return null;
 try{
  const db=createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const r=await db.rpc("crm_list_leads",{p_actor:user.id});
  if(r.error||!Array.isArray(r.data))return null;
  const valid=(v:unknown):v is CrmLead=>!!v&&typeof v==="object"&&["lead_id","company_name","cvr_number","seller_name","lead_status","registered_at"].every(k=>typeof (v as Record<string,unknown>)[k]==="string")&&"pilot" in v&&typeof v.pilot==="boolean";
  if(!r.data.every(valid))return null;
  return r.data.slice(0,100);
 }catch{return null;}
}
