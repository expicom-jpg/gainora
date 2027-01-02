import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), session: vi.fn(), createClient: vi.fn(),
  lookup: vi.fn(), rpc: vi.fn()
}));
vi.mock("@/lib/supabase/server", () => ({createSupabaseServerClient: mocks.session}));
vi.mock("@supabase/supabase-js", () => ({createClient: mocks.createClient}));
vi.mock("@/lib/sales/cvr", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/sales/cvr")>(),
  lookupCvr: mocks.lookup
}));
import { POST } from "./route";

const actor="00000000-0000-4000-8000-000000000301";
const other="00000000-0000-4000-8000-000000000302";
const origin="https://gainora-preview.vercel.app";
const baseEnv={
  VERCEL_ENV:"preview",NEXT_PUBLIC_APP_ENV:"staging",REAL_CUSTOMER_DATA_READY:"false",
  CRM_LIVE_ENABLED:"true",CVR_API_KEY:"synthetic-test-only",
  NEXT_PUBLIC_SUPABASE_URL:"https://authdb.supabase.co",
  CRM_LIVE_DB_URL:"https://isolateddb.supabase.co",
  CRM_LIVE_DB_SERVICE_KEY:"sb_secret_synthetic_test_only",
  CRM_CAPTURE_ORIGIN:origin,CRM_CAPTURE_ALLOWED_USER_IDS:actor
};
const valid={cvr:"99000001",sellerId:actor};
const profile={
  companyForm:"ApS",started:null,ceased:null,address:"Synthetic address",
  city:null,municipality:null,branches:[],advertisingProtection:"unknown",
  retrievedAt:"2026-12-27T12:00:00Z",contactEmail:"never-retain@example.invalid"
};
function request(body: unknown=valid, headerOrigin: string|null=origin, urlOrigin=origin, contentType="application/json"){
  const headers=new Headers({"content-type":contentType});
  if(headerOrigin!==null)headers.set("origin",headerOrigin);
  return new NextRequest(urlOrigin+"/api/sales/crm/capture",{method:"POST",headers,body:JSON.stringify(body)});
}
function noExternalCalls(){
  expect(mocks.lookup).not.toHaveBeenCalled();
  expect(mocks.createClient).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
}
beforeEach(()=>{
  vi.resetAllMocks();
  Object.entries(baseEnv).forEach(([key,value])=>vi.stubEnv(key,value));
  vi.stubGlobal("fetch",vi.fn().mockRejectedValue(new Error("No network in CRM route tests")));
  mocks.getUser.mockResolvedValue({data:{user:{id:actor,email_confirmed_at:"2026-12-01"}},error:null});
  mocks.session.mockResolvedValue({auth:{getUser:mocks.getUser}});
  mocks.lookup.mockResolvedValue({kind:"found",cvr:valid.cvr,name:"Synthetic test company",status:"aktiv",profile});
  mocks.createClient.mockReturnValue({rpc:mocks.rpc});
  mocks.rpc.mockResolvedValue({data:[{outcome:"saved",lead_id:"internal-id"}],error:null});
});
afterEach(()=>{
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("CRM capture server authorization boundary (fully mocked external services)",()=>{
  it.each([
    ["VERCEL_ENV","production"],["CRM_LIVE_ENABLED","false"],
    ["REAL_CUSTOMER_DATA_READY","true"],["NEXT_PUBLIC_APP_ENV","production"],
    ["CRM_LIVE_DB_URL",baseEnv.NEXT_PUBLIC_SUPABASE_URL],["CRM_CAPTURE_ALLOWED_USER_IDS","*"]
  ])("rejects unsafe configuration %s before auth or network",async(key,value)=>{
    vi.stubEnv(key,value);
    expect((await POST(request())).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();noExternalCalls();
  });
  it.each([
    [null,origin],["https://other.invalid",origin],[origin,"https://other.invalid"]
  ])("rejects mismatched/missing request origin and host",async(headerOrigin,urlOrigin)=>{
    expect((await POST(request(valid,headerOrigin,urlOrigin))).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();noExternalCalls();
  });
  it.each([
    {data:{user:null},error:null},
    {data:{user:{id:other,email_confirmed_at:"2026-12-01"}},error:null},
    {data:{user:{id:actor,email_confirmed_at:null}},error:null},
    {data:{user:{id:actor,email_confirmed_at:"2026-12-01"}},error:{message:"invalid session"}}
  ])("rejects absent, unapproved, unconfirmed or errored verified identity",async(result)=>{
    mocks.getUser.mockResolvedValue(result);
    expect((await POST(request())).status).toBe(403);noExternalCalls();
  });
  it.each([
    {...valid,p_actor:other},{...valid,p_snapshot:{name:"forged"}},
    {...valid,sellerId:"invalid"},{...valid,pilot:"true"},
    {...valid,cvr:"not-a-cvr"},{...valid,extra:"x".repeat(300)}
  ])("rejects untrusted or oversize payload %j before lookup",async(body)=>{
    expect((await POST(request(body))).status).toBe(400);noExternalCalls();
  });
  it("rejects non-JSON input",async()=>{
    expect((await POST(request(valid,origin,origin,"text/plain"))).status).toBe(400);noExternalCalls();
  });
  it("uses only the verified actor, server-fetched snapshot, and isolated database",async()=>{
    const result=await POST(request());
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({outcome:"saved"});
    expect(mocks.getUser).toHaveBeenCalledTimes(1);
    expect(mocks.lookup).toHaveBeenCalledExactlyOnceWith(valid.cvr,baseEnv.CVR_API_KEY);
    expect(mocks.createClient).toHaveBeenCalledExactlyOnceWith(baseEnv.CRM_LIVE_DB_URL,baseEnv.CRM_LIVE_DB_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("crm_capture_verified_cvr",{
      p_actor:actor,p_assignee:actor,p_cvr:valid.cvr,p_name:"Synthetic test company",
      p_retrieved_at:profile.retrievedAt,p_snapshot:{
        companyForm:"ApS",started:null,ceased:null,address:null,city:null,municipality:null,
        branches:[],advertisingProtection:"unknown",registerStatus:"aktiv"
      }
    });
  });
  it("does not grant a requested other-seller assignment when the database denies it",async()=>{
    mocks.rpc.mockResolvedValue({data:[{outcome:"not_authorized"}],error:null});
    const result=await POST(request({...valid,sellerId:other,pilot:true}));
    expect(result.status).toBe(403);
    expect(await result.json()).toEqual({outcome:"not_authorized"});
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("crm_register_pilot_candidate",expect.objectContaining({p_actor:actor,p_assignee:other}));
  });
  it("rejects unverified or inactive registry result before creating a database client",async()=>{
    mocks.lookup.mockResolvedValue({kind:"found",cvr:valid.cvr,name:"Synthetic",status:"ophørt",profile});
    expect((await POST(request())).status).toBe(422);
    expect(mocks.createClient).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([
    {data:null,error:{message:"synthetic database failure"}},
    {data:[{outcome:"unexpected",lead_id:"internal-id"}],error:null},
    {data:[],error:null}
  ])("fails closed on database error or unknown response",async(result)=>{
    mocks.rpc.mockResolvedValue(result);
    const response=await POST(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({outcome:"uncertain"});
  });
});
