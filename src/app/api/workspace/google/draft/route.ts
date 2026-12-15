import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { workspaceConfig, eligibleUser, readAccess, createGmailDraft, GMAIL_ACCESS_COOKIE, WORKSPACE_PATH } from "@/lib/workspace/google";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX_FORM_BYTES=24_000;

async function boundedForm(request:NextRequest) {
  if (!(request.headers.get("content-type")??"").startsWith("application/x-www-form-urlencoded")) return null;
  const reader=request.body?.getReader();
  if(!reader)return null;
  let size=0;const chunks:Uint8Array[]=[];
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_FORM_BYTES){await reader.cancel();return null;}chunks.push(value);}}
  finally{reader.releaseLock();}
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
export async function POST(request:NextRequest){
  const config=workspaceConfig();
  if(!config || !config.gmailEnabled || request.nextUrl.origin!==config.origin || request.headers.get("origin")!==config.origin)return new NextResponse("Forbidden",{status:403});
  const finish=(status:string)=>{
    const url=new URL(WORKSPACE_PATH,config.origin);url.searchParams.set("draft",status);
    const res=NextResponse.redirect(url,303);res.headers.set("Cache-Control","no-store");return res;
  };
  const db=await createSupabaseServerClient();
  const {data:{user},error}=await db.auth.getUser();
  if(error || !user || !eligibleUser(user,config))return new NextResponse("Forbidden",{status:403});
  const token=readAccess(config,user,request.cookies.get(GMAIL_ACCESS_COOKIE)?.value,Date.now(),"gmail");
  if(!token)return finish("connect");
  let form:URLSearchParams|null;
  try{form=await boundedForm(request);}catch{return finish("invalid");}
  if(!form)return finish("invalid");
  // No mail sending endpoint exists. Do not automatically retry draft creation.
  try{await createGmailDraft(config,user,token,{recipient:form.get("recipient")??"",subject:form.get("subject")??"",body:form.get("body")??""});return finish("created");}
  catch(e){return finish(e instanceof Error && e.message==="INVALID_DRAFT"?"invalid":"uncertain");}
}
