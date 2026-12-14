import { describe, expect, it, vi } from "vitest";
import { canLookupCvr, lookupCvr, normalizeCvr, parseCompany } from "./cvr";
const viewer = {id:"founder", email_confirmed_at:"2026-01-01"};
const env = { VERCEL_ENV:"preview",NEXT_PUBLIC_APP_ENV:"staging",REAL_CUSTOMER_DATA_READY:"false",CVR_LOOKUP_ENABLED:"true",CVR_API_KEY:"mock-only",GAINORA_FOUNDER_DEMO_USER_ID:"founder" };
const current = {navn:"Synthetic company",status:"Aktiv",registreringFra:"2020-01-01T00:00:00Z",registreringTil:null,virkningFra:"2020-01-01T00:00:00Z",virkningTil:null};
const payload = (nodes: unknown[], hasNextPage=false) => ({data:{CVR_Virksomhed:{nodes,pageInfo:{hasNextPage}}}});
describe("CVR read-only preview",()=>{
  it("restricts access to confirmed founder in staging preview",()=>{
    expect(canLookupCvr(viewer,env)).toBe(true);
    expect(canLookupCvr({...viewer,id:"another"},env)).toBe(false);
    expect(canLookupCvr({...viewer,email_confirmed_at:null},env)).toBe(false);
    expect(canLookupCvr(viewer,{...env,VERCEL_ENV:"production"})).toBe(false);
    expect(canLookupCvr(viewer,{...env,CVR_LOOKUP_ENABLED:"false"})).toBe(false);
  });
  it("validates input before constructing a query",async()=>{
    expect(normalizeCvr(" 12345678 ")).toBe("12345678");
    const f=vi.fn<typeof fetch>();
    expect(await lookupCvr("12345678} query", "mock-only", f)).toEqual({kind:"invalid"});
    expect(f).not.toHaveBeenCalled();
  });
  it("selects current record, not historical or future records",()=>{
    const now=Date.parse("2026-12-14T00:00:00Z");
    expect(parseCompany(payload([{...current,virkningTil:"2024-01-01"},current]),"12345678",now)).toEqual({kind:"found",cvr:"12345678",name:"Synthetic company",status:"Aktiv"});
    expect(parseCompany(payload([{...current,virkningFra:"2030-01-01"}]),"12345678",now)).toEqual({kind:"missing"});
    expect(parseCompany(payload([current,current]),"12345678",now)).toEqual({kind:"ambiguous"});
    expect(parseCompany(payload([current],true),"12345678",now)).toEqual({kind:"ambiguous"});
  });
  it("does not expose upstream errors or secrets", async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({errors:[{message:"mock-only"}]})));
    expect(await lookupCvr("12345678","mock-only",f)).toEqual({kind:"unavailable"});
    const bad=vi.fn<typeof fetch>().mockRejectedValue(new Error("mock-only"));
    expect(await lookupCvr("12345678","mock-only",bad)).toEqual({kind:"unavailable"});
  });
  it("uses fixed HTTPS endpoint and a bounded read-only query", async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload([current]))));
    expect((await lookupCvr("12345678","mock-only",f)).kind).toBe("found");
    const [url,opts]=f.mock.calls[0];
    expect(new URL(String(url)).origin).toBe("https://graphql.datafordeler.dk");
    expect(new URL(String(url)).pathname).toBe("/CVR/v1");
    expect(opts?.redirect).toBe("error");
    expect(opts?.cache).toBe("no-store");
    expect(opts?.body).toContain("CVRNummer: { eq: 12345678 }");
  });
});
