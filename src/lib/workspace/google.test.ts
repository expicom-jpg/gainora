import { describe, expect, it, vi, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { workspaceConfig, eligibleUser, startAuthorization, verifyState, sealAccess, readAccess, verifiedGoogleIdentity, parseEvents, readAgenda, exchangeAuthorization, CALENDAR_SCOPE } from "./google";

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
