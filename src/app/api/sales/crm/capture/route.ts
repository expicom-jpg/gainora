import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { canCaptureCrm,crmCaptureConfig,prepareCapture,readCaptureOutcome } from "@/lib/sales/crm-capture";
import { normalizeCvr,lookupCvr } from "@/lib/sales/cvr";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function response(outcome:string,status=200){return NextResponse.json({outcome},{status,headers:{"Cache-Control":"no-store"}});}
async function readInput(request:NextRequest):Promise<{cvr:string;sellerId:string}|null>{
  if(!request.headers.get("content-type")?.startsWith("application/json"))return null;
  const reader=request.body?.getReader();if(!reader)return null;
  let bytes=0;const chunks:Uint8Array[]=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>256){await reader.cancel();return null;}chunks.push(value);}
    const x:unknown=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==2||!("cvr" in x)||!("sellerId" in x))return null;
    const cvr=normalizeCvr(x.cvr);
    const sellerId=x.sellerId;
    if(!cvr||typeof sellerId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sellerId))return null;
    return {cvr,sellerId};
  }catch{return null;}finally{reader.releaseLock();}
}
export async function POST(request:NextRequest){
  const config=crmCaptureConfig();
  if(!config||request.nextUrl.origin!==config.origin||request.headers.get("origin")!==config.origin)return response("not_authorized",403);
  try{
    const session=await createSupabaseServerClient();
    const {data:{user},error}=await session.auth.getUser();
    if(error||!user||!canCaptureCrm(user,config))return response("not_authorized",403);
    const input=await readInput(request);if(!input)return response("invalid",400);
    const verified=prepareCapture(await lookupCvr(input.cvr,process.env.CVR_API_KEY!));
    if(!verified)return response("unavailable",422);
    // Only the requested assignee is user-selected; the RPC checks assignment authorization. Actor and profile are server verified.
    // Use the separately configured isolated test database, never the shared Auth database.
    const db=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const result=await db.rpc("crm_capture_verified_cvr",{p_actor:user.id,p_assignee:input.sellerId,...verified});
    if(result.error)return response("uncertain",503);
    const outcome=readCaptureOutcome(result.data);
    return outcome ? response(outcome,outcome==="not_authorized"?403:200):response("uncertain",503);
  }catch{return response("uncertain",503);}
}
