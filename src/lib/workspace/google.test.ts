import { describe, expect, it, vi, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { workspaceConfig, eligibleUser, startAuthorization, verifyState, sealAccess, readAccess, verifiedGoogleIdentity, parseEvents, readAgenda, exchangeAuthorization, CALENDAR_SCOPE, GMAIL_SCOPE, verifiedFlow, buildDraftMime, createGmailDraft } from "./google";

const env = {
  NEXT_PUBLIC_APP_ENV:"staging", GOOGLE_WORKSPACE_ENABLED:"true",
  GOOGLE_WORKSPACE_CLIENT_ID:"fake-client", GOOGLE_WORKSPACE_CLIENT_SECRET:"fake-secret",
  GOOGLE_WORKSPACE_COOKIE_KEY:Buffer.alloc(32,7).toString("base64"),
  GOOGLE_WORKSPACE_REDIRECT_URI:"https://test.example.org/api/workspace/google/callback",
  GOOGLE_WORKSPACE_ALLOWED_EMAILS:"first@gainora.dk,second@gainora.dk",
  GOOGLE_WORKSPACE_CALENDARS:JSON.stringify({Salg:"synthetic@group.calendar.google.com"})
};
const config = workspaceConfig(env)!;
const user = {id:"first-user",email:"first@gainora.dk",email_confirmed_at:"verified"};
const other = {id:"second-user",email:"second@gainora.dk",email_confirmed_at:"verified"};
afterEach(()=>vi.unstubAllGlobals());

describe("Workspace release and account gates",()=>{
  it("is disabled by default and rejects unsafe config",()=>{
    expect(workspaceConfig({})).toBeNull();
    expect(workspaceConfig({...env, NEXT_PUBLIC_APP_ENV:"production"})).toBeNull();
    expect(workspaceConfig({...env, GOOGLE_WORKSPACE_REDIRECT_URI:"http://test.example.org/api/workspace/google/callback"})).toBeNull();
    expect(workspaceConfig({...env, GOOGLE_WORKSPACE_ALLOWED_EMAILS:"someone@gmail.com"})).toBeNull();
    expect(workspaceConfig({...env, GOOGLE_WORKSPACE_COOKIE_KEY:"short"})).toBeNull();
    expect(workspaceConfig({...env, GOOGLE_WORKSPACE_CALENDARS:'{"Salg":"primary"}'})).toBeNull();
  });
  it("permits only verified nominated users",()=>{
    expect(eligibleUser(user,config)).toBe(true);
    expect(eligibleUser({...user,email_confirmed_at:null},config)).toBe(false);
    expect(eligibleUser({...user,email:"other@gainora.dk"},config)).toBe(false);
    expect(eligibleUser({...user,email:"first@gainora.dk.evil.example"},config)).toBe(false);
  });
  it("requests only the calendar read scope and binds state to user with PKCE",()=>{
    const flow=startAuthorization(config,user,1000);
    expect(flow.url.origin).toBe("https://accounts.google.com");
    expect(flow.url.searchParams.get("scope")).toBe("openid email "+CALENDAR_SCOPE);
    expect(flow.url.searchParams.get("access_type")).toBe("online");
    expect(flow.url.searchParams.get("code_challenge_method")).toBe("S256");
    const state=flow.url.searchParams.get("state");
    expect(verifyState(config,user,flow.cookie,state,2000)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyState(config,other,flow.cookie,state,2000)).toBeNull();
    expect(verifyState(config,user,flow.cookie,"wrong",2000)).toBeNull();
    expect(verifyState(config,user,flow.cookie,state,700000)).toBeNull();
  });
  it("rejects unverified, personal, wrong-domain and different Google accounts",()=>{
    const profile={sub:"google-id",email:user.email,email_verified:true,hd:"gainora.dk"};
    expect(verifiedGoogleIdentity(profile,user,config)).toBe(true);
    expect(verifiedGoogleIdentity({...profile,email_verified:false},user,config)).toBe(false);
    expect(verifiedGoogleIdentity({...profile,hd:"example.com"},user,config)).toBe(false);
    expect(verifiedGoogleIdentity({...profile,email:other.email},user,config)).toBe(false);
    expect(verifiedGoogleIdentity({...profile,hd:undefined},user,config)).toBe(false);
  });
  it("encrypts the access token, rejects other users, expiry and ciphertext tampering",()=>{
    const token="test_access_token";
    const sealed=sealAccess(config,user,token,3600,1000);
    expect(sealed.ttl).toBe(3300);
    expect(sealed.cookie).not.toContain(token);
    expect(readAccess(config,user,sealed.cookie,2000)).toBe(token);
    expect(readAccess(config,other,sealed.cookie,2000)).toBeNull();
    expect(readAccess(config,user,sealed.cookie,4_000_000)).toBeNull();
    const bytes=Buffer.from(sealed.cookie,"base64url");bytes[30]^=1;
    expect(readAccess(config,user,bytes.toString("base64url"),2000)).toBeNull();
    expect(readAccess({...config,key:randomBytes(32)},user,sealed.cookie,2000)).toBeNull();
  });
});
describe("Calendar read-only data handling",()=>{
  it("masks shared private events, ignores cancelled and avoids exposing guest details",()=>{
    const result=parseEvents({items:[{id:"1",summary:"Confidential",visibility:"private",start:{date:"2026-12-14"},end:{date:"2026-12-15"},attendees:[{email:"private@example.org"}]},{id:"2",status:"cancelled",start:{date:"2026-12-14"},end:{date:"2026-12-15"}}],nextPageToken:"more"},config.calendars[1]);
    expect(result.events).toEqual([{key:"Salg:1",title:"Optaget",calendar:"Salg",start:"2026-12-14",end:"2026-12-15",allDay:true}]);
    expect(result.limited).toBe(true);
  });
  it("fetches only approved calendars using GET and selected fields, handles a partial failure",async()=>{
    const f=vi.fn(async(url:URL)=>url.pathname.includes("/primary/")?new Response(JSON.stringify({items:[{id:"x",summary:"Demo",start:{dateTime:"2026-12-14T10:00:00Z"},end:{dateTime:"2026-12-14T11:00:00Z"}}]})):new Response("denied",{status:403}));
    vi.stubGlobal("fetch",f);
    const agenda=await readAgenda(config,"synthetic",new Date("2026-12-13T00:00:00Z"));
    expect(agenda.events[0].title).toBe("Demo");
    expect(agenda.unavailable).toEqual(["Salg"]);
    expect(f).toHaveBeenCalledTimes(2);
    for(const [url] of f.mock.calls){expect(url.origin).toBe("https://www.googleapis.com");expect(url.searchParams.get("fields")).not.toContain("attendees");expect(url.searchParams.get("timeZone")).toBe("Europe/Copenhagen");}
  });
  it("rejects token exchange for an unrelated Google identity",async()=>{
    const f=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({access_token:"synthetic",expires_in:3600,scope:CALENDAR_SCOPE,token_type:"Bearer"}))).mockResolvedValueOnce(new Response(JSON.stringify({sub:"id",web:"",email:other.email,email_verified:true,hd:"gainora.dk"})));
    vi.stubGlobal("fetch",f);
    await expect(exchangeAuthorization(config,user,"once","verifier")).rejects.toThrow("ACCOUNT_MISMATCH");
  });
});

describe("Gmail pilot draft-only controls",()=>{
  const gmailConfig=workspaceConfig({...env,GOOGLE_WORKSPACE_GMAIL_DRAFTS_ENABLED:"true"})!;
  const input={recipient:"demo@example.org",subject:"Tak for samtalen – ÆØÅ",body:"Hej Demo,\nTak!"};
  it("requires separate opt-in and requests only Gmail compose scope",()=>{
    expect(()=>startAuthorization(config,user,1000,"gmail")).toThrow("NOT_ALLOWED");
    const flow=startAuthorization(gmailConfig,user,1000,"gmail");
    expect(flow.url.searchParams.get("scope")).toBe("openid email "+GMAIL_SCOPE);
    expect(verifiedFlow(gmailConfig,user,flow.cookie,flow.url.searchParams.get("state"),2000)?.feature).toBe("gmail");
    expect(verifiedFlow(config,user,flow.cookie,flow.url.searchParams.get("state"),2000)).toBeNull();
  });
  it("cannot reuse calendar access as a Gmail session, or vice versa",()=>{
    const c=sealAccess(gmailConfig,user,"calendar-token",3600,1000);
    const g=sealAccess(gmailConfig,user,"gmail-token",3600,1000,"gmail");
    expect(readAccess(gmailConfig,user,c.cookie,2000,"gmail")).toBeNull();
    expect(readAccess(gmailConfig,user,g.cookie,2000)).toBeNull();
    expect(readAccess(gmailConfig,other,g.cookie,2000,"gmail")).toBeNull();
    expect(readAccess(gmailConfig,user,g.cookie,2000,"gmail")).toBe("gmail-token");
  });
  it("encodes an UTF-8 MIME draft and rejects mail-header injection",()=>{
    const raw=Buffer.from(buildDraftMime(user.email,input),"base64url").toString("utf8");
    expect(raw).toContain("From: first@gainora.dk\r\nTo: demo@example.org\r\n");
    expect(raw).toContain("Subject: =?UTF-8?B?");
    expect(raw).toContain("Content-Transfer-Encoding: base64");
    expect(raw).not.toContain("\r\nBcc:");
    expect(()=>buildDraftMime(user.email,{...input,subject:"Hello\r\nBcc: x@example.org"})).toThrow("INVALID_DRAFT");
    expect(()=>buildDraftMime(user.email,{...input,recipient:"foo@example.org\r\nCc: bar@example.org"})).toThrow("INVALID_DRAFT");
    expect(()=>buildDraftMime(user.email,{...input,recipient:"one@example.org,two@example.org"})).toThrow("INVALID_DRAFT");
  });
  it("only calls the Gmail drafts creation endpoint, never a send endpoint",async()=>{
    const f=vi.fn(async()=>new Response(JSON.stringify({id:"synthetic-draft"})));
    vi.stubGlobal("fetch",f);
    expect(await createGmailDraft(gmailConfig,user,"synthetic-gmail-token",input)).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith("https://gmail.googleapis.com/gmail/v1/users/me/drafts",expect.objectContaining({method:"POST",body:expect.stringContaining("raw")}));
    await expect(createGmailDraft(config,user,"synthetic",input)).rejects.toThrow("NOT_ALLOWED");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("does not automatically retry ambiguous draft creation",async()=>{
    const f=vi.fn().mockRejectedValue(new Error("network timeout"));
    vi.stubGlobal("fetch",f);
    await expect(createGmailDraft(gmailConfig,user,"synthetic",input)).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("Explicit verified account binding",()=>{
 const id="00000000-0000-4000-8000-000000000099";
 const founder={id,email:"private@example.org",email_confirmed_at:"verified"};
 const binding=workspaceConfig({...env,GOOGLE_WORKSPACE_ACCOUNT_BINDINGS:JSON.stringify({[id]:{appEmail:founder.email,googleEmail:"first@gainora.dk"}})})!;
 const profile={sub:"google-id",email:"first@gainora.dk",email_verified:true,hd:"gainora.dk"};
 it("allows only the explicitly mapped app identity and verified firm Google account",()=>{
  expect(eligibleUser(founder,binding)).toBe(true);
  expect(eligibleUser({...founder,id:"another"},binding)).toBe(false);
  expect(eligibleUser({...founder,email:"different@example.org"},binding)).toBe(false);
  expect(eligibleUser({...founder,email_confirmed_at:null},binding)).toBe(false);
  expect(eligibleUser(user,binding)).toBe(false);
  expect(verifiedGoogleIdentity(profile,founder,binding)).toBe(true);
  expect(verifiedGoogleIdentity({...profile,email:founder.email},founder,binding)).toBe(false);
  expect(startAuthorization(binding,founder,1000).url.searchParams.get("login_hint")).toBe("first@gainora.dk");
 });
 it("invalidates state and tokens when mapping is removed or changed",()=>{
  const flow=startAuthorization(binding,founder,1000), access=sealAccess(binding,founder,"token",3600,1000);
  expect(verifyState(binding,founder,flow.cookie,flow.url.searchParams.get("state"),2000)).not.toBeNull();
  expect(readAccess(binding,founder,access.cookie,2000)).toBe("token");
  expect(readAccess(config,founder,access.cookie,2000)).toBeNull();
  expect(verifyState(config,founder,flow.cookie,flow.url.searchParams.get("state"),2000)).toBeNull();
 });
 it("rejects malformed or unapproved mappings",()=>{
  expect(workspaceConfig({...env,GOOGLE_WORKSPACE_ACCOUNT_BINDINGS:JSON.stringify({[id]:{appEmail:founder.email,googleEmail:"not-allowed@gainora.dk"}})})).toBeNull();
  expect(workspaceConfig({...env,GOOGLE_WORKSPACE_ACCOUNT_BINDINGS:'{"invalid":{"appEmail":"a@example.org","googleEmail":"first@gainora.dk"}}'})).toBeNull();
 });
});
