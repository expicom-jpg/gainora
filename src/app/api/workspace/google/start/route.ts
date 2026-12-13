import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { workspaceConfig, eligibleUser, featureAvailable, startAuthorization, cookieOptions, STATE_COOKIE, WORKSPACE_PATH } from "@/lib/workspace/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const config = workspaceConfig();
  if (!config) return NextResponse.redirect(new URL(WORKSPACE_PATH,request.url),303);
  if (request.nextUrl.origin !== config.origin || request.headers.get("origin") !== config.origin) return new NextResponse("Forbidden",{status:403});
  const db = await createSupabaseServerClient();
  const {data:{user},error} = await db.auth.getUser();
  if (error || !user || !eligibleUser(user,config)) return new NextResponse("Forbidden",{status:403});
  const target=request.nextUrl.searchParams.get('feature') ?? 'calendar';
  if ((target !== 'calendar' && target !== 'gmail') || !featureAvailable(config,target)) return new NextResponse('Forbidden',{status:403});
  const flow = startAuthorization(config,user,Date.now(),target);
  const response = NextResponse.redirect(flow.url,303);
  response.cookies.set(STATE_COOKIE,flow.cookie,{...cookieOptions,maxAge:600});
  response.headers.set("Cache-Control","no-store");
  response.headers.set("Referrer-Policy","no-referrer");
  return response;
}
