import {describe,it,expect} from "vitest";
import {crmCaptureConfig,canCaptureCrm,prepareCapture,readCaptureOutcome} from "./crm-capture";
const id="00000000-0000-4000-8000-000000000301";
const env={VERCEL_ENV:"preview",NEXT_PUBLIC_APP_ENV:"staging",REAL_CUSTOMER_DATA_READY:"false",CRM_LIVE_ENABLED:"true",CVR_API_KEY:"synthetic",NEXT_PUBLIC_SUPABASE_URL:"https://authdb.supabase.co",CRM_LIVE_DB_URL:"https://isolateddb.supabase.co",CRM_LIVE_DB_SERVICE_KEY:"sb_secret_synthetic",CRM_CAPTURE_ORIGIN:"https://gainora-preview.vercel.app",CRM_CAPTURE_ALLOWED_USER_IDS:id};
describe("gated CVR CRM capture",()=>{
 it("requires separate database and explicit preview configuration",()=>{
   expect(crmCaptureConfig(env)).not.toBeNull();
   expect(crmCaptureConfig({...env,CRM_LIVE_DB_URL:env.NEXT_PUBLIC_SUPABASE_URL})).toBeNull();
   expect(crmCaptureConfig({...env,VERCEL_ENV:"production"})).toBeNull();
   expect(crmCaptureConfig({...env,CRM_LIVE_ENABLED:"false"})).toBeNull();
   expect(crmCaptureConfig({...env,CRM_CAPTURE_ALLOWED_USER_IDS:"*"})).toBeNull();
   expect(crmCaptureConfig({...env,CRM_LIVE_DB_URL:"https://example.invalid"})).toBeNull();
 });
 it("checks confirmed immutable user identity",()=>{
   const cfg=crmCaptureConfig(env);
   expect(canCaptureCrm({id,email_confirmed_at:"2026-01-01"},cfg)).toBe(true);
   expect(canCaptureCrm({id:"someone-else",email_confirmed_at:"2026-01-01"},cfg)).toBe(false);
   expect(canCaptureCrm({id,email_confirmed_at:null},cfg)).toBe(false);
 });
 it("only accepts successful active enriched CVR record, constructs allowlisted snapshot",()=>{
   expect(prepareCapture({kind:"found",cvr:"12345678",name:"Fictional",status:"aktiv"})).toBeNull();
   const profile={companyForm:"ApS",started:null,ceased:null,address:null,city:null,municipality:null,branches:[],advertisingProtection:"unknown" as const,retrievedAt:"2026-12-14T00:00:00Z",unexpectedContact:"not retained"};
   expect(prepareCapture({kind:"found",cvr:"12345678",name:"Fictional",status:"ophørt",profile})).toBeNull();
   const result=prepareCapture({kind:"found",cvr:"12345678",name:"Fictional",status:"aktiv",profile});
   expect(result?.p_snapshot).not.toHaveProperty("unexpectedContact");
   expect(result?.p_snapshot.address).toBeNull();
   expect(result?.p_snapshot.advertisingProtection).toBe("unknown");
 });
 it("rejects malformed RPC response",()=>{
   expect(readCaptureOutcome([{outcome:"saved"}])).toBe("saved");
   expect(readCaptureOutcome([{outcome:"pilot_saved"}])).toBe("pilot_saved");
   expect(readCaptureOutcome([{outcome:"already_pilot"}])).toBe("already_pilot");
   expect(readCaptureOutcome([{outcome:"invented",lead_id:"fake"}])).toBeNull();
   expect(readCaptureOutcome([{outcome:"saved"},{outcome:"saved"}])).toBeNull();
 });
});
