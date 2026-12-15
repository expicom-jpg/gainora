import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { workspaceConfig, eligibleUser, verifiedFlow, exchangeAuthorization, cookieOptions, STATE_COOKIE, ACCESS_COOKIE, GMAIL_ACCESS_COOKIE, WORKSPACE_PATH } from "@/lib/workspace/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const config = workspaceConfig();
  if (!config || request.nextUrl.origin !== config.origin) return new NextResponse("Workspace unavailable",{status:403});
  const finish = (status: string) => {
    const url = new URL(WORKSPACE_PATH,config.origin); url.searchParams.set("connection",status);
    const res = NextResponse.redirect(url,303);
    res.cookies.set(STATE_COOKIE,"",{...cookieOptions,maxAge:0});
    res.headers.set("Cache-Control","no-store");
    res.headers.set("Referrer-Policy","no-referrer");
    return res;
  };
  const db = await createSupabaseServerClient();
  const {data:{user},error} = await db.auth.getUser();
  if (error || !user || !eligibleUser(user,config)) return finish("denied");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const flow = verifiedFlow(config,user,request.cookies.get(STATE_COOKIE)?.value,state);
  if (!flow || !code || code.length>4096 || request.nextUrl.searchParams.has("error")) return finish("denied");
  try {
    const session = await exchangeAuthorization(config,user,code,flow.verifier,flow.feature);
    const res = finish(flow.feature === "gmail" ? "gmail-connected" : "connected");
    res.cookies.set(flow.feature === "gmail" ? GMAIL_ACCESS_COOKIE : ACCESS_COOKIE,session.cookie,{...cookieOptions,maxAge:session.ttl});
    return res;
  } catch {
    // Deliberately avoid logging codes, bearer tokens or Google response content.
    return finish("denied");
  }
}
