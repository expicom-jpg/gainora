import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { workspaceConfig, cookieOptions, STATE_COOKIE, ACCESS_COOKIE, GMAIL_ACCESS_COOKIE, WORKSPACE_PATH } from "@/lib/workspace/google";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const config = workspaceConfig();
  if (!config || request.nextUrl.origin !== config.origin || request.headers.get("origin") !== config.origin) return new NextResponse("Forbidden",{status:403});
  const db = await createSupabaseServerClient();
  const {data:{user},error} = await db.auth.getUser();
  if (error || !user) return new NextResponse("Forbidden",{status:403});
  const res = NextResponse.redirect(new URL(WORKSPACE_PATH,config.origin),303);
  for (const name of [STATE_COOKIE,ACCESS_COOKIE,GMAIL_ACCESS_COOKIE]) res.cookies.set(name,"",{...cookieOptions,maxAge:0});
  res.headers.set("Cache-Control","no-store");
  return res;
}
