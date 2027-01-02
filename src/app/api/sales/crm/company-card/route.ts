import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { canCaptureCrm,crmCaptureConfig } from '@/lib/sales/crm-capture';
import { companyCardsEnabled,readCompanyCardInput } from '@/lib/sales/crm-company-card';
export const runtime='nodejs';
export const dynamic='force-dynamic';
function respond(outcome:string,status=200){return NextResponse.json({outcome},{status,headers:{'Cache-Control':'no-store'}});}
export async function POST(request:NextRequest){
  const cfg=crmCaptureConfig();
  if(!companyCardsEnabled()||!cfg||request.nextUrl.origin!==cfg.origin||request.headers.get('origin')!==cfg.origin)return respond('not_authorized',403);
  try{
    const session=await createSupabaseServerClient();
    const {data:{user},error}=await session.auth.getUser();
    if(error||!user||!canCaptureCrm(user,cfg))return respond('not_authorized',403);
    if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return respond('invalid',400);
    const reader=request.body?.getReader();if(!reader)return respond('invalid',400);
    const chunks:Uint8Array[]=[];let bytes=0;
    try {while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>16000){await reader.cancel();return respond('invalid',400);}chunks.push(value);}}
    finally{reader.releaseLock();}
    let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return respond('invalid',400);}
    const input=readCompanyCardInput(raw);if(!input)return respond('invalid',400);
    const c=input.card;
    const db=createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const r=await db.rpc('crm_save_company_card',{p_actor:user.id,p_lead:input.leadId,p_revision:c.revision,p_contact_name:c.contact_name,p_contact_email:c.contact_email,p_contact_phone:c.contact_phone,p_notes:c.notes,p_next_meeting:c.next_meeting});
    if(r.error)return respond('uncertain',503);
    if(r.data==='saved')return respond('saved');
    if(r.data==='conflict')return respond('conflict',409);
    if(r.data==='invalid')return respond('invalid',400);
    if(r.data==='unavailable')return respond('unavailable',404);
    return respond('uncertain',503);
  }catch{return respond('uncertain',503);}
}
