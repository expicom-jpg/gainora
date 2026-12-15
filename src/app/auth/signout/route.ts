import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, STATE_COOKIE, GMAIL_ACCESS_COOKIE, cookieOptions } from "@/lib/workspace/google";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();

  const response = NextResponse.redirect(new URL("/login", request.url), { status: 302 });
  for (const name of [ACCESS_COOKIE, STATE_COOKIE, GMAIL_ACCESS_COOKIE]) response.cookies.set(name, "", {...cookieOptions,maxAge:0});
  return response;
}
