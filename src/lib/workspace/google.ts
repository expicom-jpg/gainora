import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const CALLBACK = "/api/workspace/google/callback";
export const STATE_COOKIE = "__Host-gainora-google-state";
export const ACCESS_COOKIE = "__Host-gainora-google-access";
export const GMAIL_ACCESS_COOKIE = "__Host-gainora-google-gmail";
export const WORKSPACE_PATH = "/dashboard/integrations/workspace";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
export type WorkspaceFeature = "calendar" | "gmail";
function requestedScope(feature: WorkspaceFeature) { return feature === "gmail" ? GMAIL_SCOPE : CALENDAR_SCOPE; }
function accessPurpose(feature: WorkspaceFeature) { return feature === "gmail" ? "gmail-access" : "access"; }
export function featureAvailable(config: WorkspaceConfig, feature: WorkspaceFeature) { return feature === "calendar" || config.gmailEnabled; }
const HOSTED_DOMAIN = "gainora.dk";
const MAX_CALENDARS = 4;
const SHARED_LABELS = ["Salg", "Ledelse", "Kundemøder", "Partneraktiviteter"];

type WorkspaceUser = { id: string; email?: string | null; email_confirmed_at?: string | null };
type CalendarRef = { id: string; label: string };
export type WorkspaceConfig = {
  clientId: string; clientSecret: string; redirectUri: string; origin: string;
  key: Buffer; allowedEmails: Set<string>; accountBindings: Map<string,{appEmail:string;googleEmail:string}>; calendars: CalendarRef[]; gmailEnabled: boolean;
};
type StateData = { userId: string; email: string; state: string; verifier: string; expiresAt: number; feature: WorkspaceFeature };
type AccessData = { userId: string; email: string; accessToken: string; expiresAt: number };
type JsonRecord = Record<string, unknown>;

export const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;
function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}
export function workspaceConfig(env: Record<string, string | undefined> = process.env): WorkspaceConfig | null {
  if (env.GOOGLE_WORKSPACE_ENABLED !== "true") return null;
  if (!["development", "staging"].includes(env.NEXT_PUBLIC_APP_ENV ?? "") && env.REAL_CUSTOMER_DATA_READY !== "true") return null;
  try {
    const redirect = new URL(env.GOOGLE_WORKSPACE_REDIRECT_URI ?? "");
    if (redirect.protocol !== "https:" || redirect.pathname !== CALLBACK || redirect.search || redirect.hash || redirect.username || redirect.password) return null;
    const key = Buffer.from(env.GOOGLE_WORKSPACE_COOKIE_KEY ?? "", "base64");
    if (key.length !== 32 || !env.GOOGLE_WORKSPACE_CLIENT_ID || !env.GOOGLE_WORKSPACE_CLIENT_SECRET) return null;
    const allowedEmails = new Set((env.GOOGLE_WORKSPACE_ALLOWED_EMAILS ?? "").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
    if (!allowedEmails.size || [...allowedEmails].some(x=>!(/^[a-z0-9._%+-]+@gainora\.dk$/.test(x)))) return null;
    const bindingInput = record(JSON.parse(env.GOOGLE_WORKSPACE_ACCOUNT_BINDINGS ?? "{}"));
    if (!bindingInput || Object.keys(bindingInput).length > 2) return null;
    const accountBindings = new Map<string,{appEmail:string;googleEmail:string}>();
    const reservedEmails = new Set<string>();
    for (const [id, raw] of Object.entries(bindingInput)) {
      const binding = record(raw);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !binding ||
          typeof binding.appEmail !== "string" || typeof binding.googleEmail !== "string") return null;
      const appEmail = binding.appEmail.trim().toLowerCase(), googleEmail = binding.googleEmail.trim().toLowerCase();
      if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(appEmail) || !allowedEmails.has(googleEmail) || reservedEmails.has(googleEmail)) return null;
      accountBindings.set(id,{appEmail,googleEmail});
      reservedEmails.add(googleEmail);
    }
    const input: unknown = JSON.parse(env.GOOGLE_WORKSPACE_CALENDARS ?? "{}");
    const entries = record(input);
    if (!entries || Object.keys(entries).length > MAX_CALENDARS) return null;
    const calendars: CalendarRef[] = [{ id: "primary", label: "Min kalender" }];
    for (const [label, id] of Object.entries(entries)) {
      if (!SHARED_LABELS.includes(label) || typeof id !== "string" || !/^[a-z0-9_-]+@group\.calendar\.google\.com$/i.test(id) || id.length > 254 || calendars.some(c=>c.id===id)) return null;
      calendars.push({ label, id });
    }
    return { clientId: env.GOOGLE_WORKSPACE_CLIENT_ID, clientSecret: env.GOOGLE_WORKSPACE_CLIENT_SECRET, redirectUri: redirect.href, origin: redirect.origin, key, allowedEmails, accountBindings, calendars, gmailEnabled: env.GOOGLE_WORKSPACE_GMAIL_DRAFTS_ENABLED === "true" };
  } catch { return null; }
}
export function expectedGoogleEmail(user: WorkspaceUser, config: WorkspaceConfig): string | null {
  if (!user.id || !user.email_confirmed_at || !user.email) return null;
  const email = user.email.toLowerCase();
  const binding = config.accountBindings.get(user.id);
  if (binding) return binding.appEmail === email && config.allowedEmails.has(binding.googleEmail) ? binding.googleEmail : null;
  // A specifically bound mailbox cannot be attached by another app identity.
  if ([...config.accountBindings.values()].some(b=>b.googleEmail===email)) return null;
  return config.allowedEmails.has(email) ? email : null;
}
export function eligibleUser(user:WorkspaceUser,config:WorkspaceConfig):boolean {
  return expectedGoogleEmail(user,config)!==null;
}
function seal(key: Buffer, purpose: string, data: unknown) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from("gainora-workspace:v1:" + purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}
function open(key: Buffer, purpose: string, encoded: string | undefined): JsonRecord | null {
  if (!encoded || encoded.length > 3900) return null;
  try {
    const bytes = Buffer.from(encoded, "base64url");
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0,12));
    decipher.setAAD(Buffer.from("gainora-workspace:v1:" + purpose));
    decipher.setAuthTag(bytes.subarray(12,28));
    return record(JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString("utf8")));
  } catch { return null; }
}
function bound(data: JsonRecord | null, user: WorkspaceUser, config:WorkspaceConfig, now: number): data is JsonRecord {
  return Boolean(data && data.userId === user.id && data.email === expectedGoogleEmail(user,config) && typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt) && data.expiresAt > now);
}
export function startAuthorization(config: WorkspaceConfig, user: WorkspaceUser, now = Date.now(), feature: WorkspaceFeature = "calendar") {
  if (!eligibleUser(user, config) || !featureAvailable(config,feature)) throw new Error("NOT_ALLOWED");
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const data: StateData = { userId: user.id, email: expectedGoogleEmail(user,config)!, state, verifier, expiresAt: now + 600_000, feature };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    scope: ["openid","email",requestedScope(feature)].join(" "), access_type: "online", prompt: "select_account", include_granted_scopes: "false",
    login_hint: data.email, hd: HOSTED_DOMAIN, state, code_challenge: challenge, code_challenge_method: "S256"
  }).toString();
  return { url, cookie: seal(config.key, "state", data) };
}
export function verifiedFlow(config: WorkspaceConfig, user: WorkspaceUser, cookie: string | undefined, state: string | null, now = Date.now()): {verifier:string; feature:WorkspaceFeature} | null {
  const data = open(config.key, "state", cookie);
  if (!eligibleUser(user, config) || !bound(data,user,config,now) || typeof data.state !== "string" || typeof data.verifier !== "string" || !state || (data.feature !== "calendar" && data.feature !== "gmail") || !featureAvailable(config,data.feature)) return null;
  const a = Buffer.from(data.state), b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a,b) ? {verifier:data.verifier,feature:data.feature} : null;
}
export function verifyState(config: WorkspaceConfig, user: WorkspaceUser, cookie: string | undefined, state: string | null, now = Date.now()) { return verifiedFlow(config,user,cookie,state,now)?.verifier ?? null; }
export function verifiedGoogleIdentity(profile: unknown, user: WorkspaceUser, config: WorkspaceConfig) {
  const p = record(profile);
  return eligibleUser(user, config) && p?.email_verified === true && p.hd === HOSTED_DOMAIN && typeof p.email === "string" && p.email.toLowerCase() === expectedGoogleEmail(user,config) && typeof p.sub === "string" && p.sub.length > 0;
}
export function sealAccess(config: WorkspaceConfig, user: WorkspaceUser, accessToken: string, expiresIn: number, now = Date.now(), feature: WorkspaceFeature = "calendar") {
  if (!eligibleUser(user, config) || !featureAvailable(config,feature) || !accessToken || accessToken.length > 2000 || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error("INVALID_TOKEN");
  const ttl = Math.min(Math.floor(expiresIn), 3300);
  const data: AccessData = { userId: user.id, email: expectedGoogleEmail(user,config)!, accessToken, expiresAt: now + ttl * 1000 };
  return { cookie: seal(config.key, accessPurpose(feature), data), ttl };
}
export function readAccess(config: WorkspaceConfig, user: WorkspaceUser, cookie: string | undefined, now = Date.now(), feature: WorkspaceFeature = "calendar"): string | null {
  const data = open(config.key,accessPurpose(feature),cookie);
  return eligibleUser(user,config) && featureAvailable(config,feature) && bound(data,user,config,now) && typeof data.accessToken === "string" && data.accessToken.length > 0 ? data.accessToken : null;
}
async function googleJson(url: URL | string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("GOOGLE_REQUEST_FAILED");
  return response.json();
}
export async function exchangeAuthorization(config: WorkspaceConfig, user: WorkspaceUser, code: string, verifier: string, feature: WorkspaceFeature = "calendar") {
  if (!eligibleUser(user,config) || !featureAvailable(config,feature)) throw new Error("NOT_ALLOWED");
  const token = record(await googleJson("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code", code_verifier: verifier })
  }));
  if (typeof token?.access_token !== "string" || typeof token.expires_in !== "number" || typeof token.scope !== "string" || !token.scope.split(/\s+/).includes(requestedScope(feature)) || typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer") throw new Error("INSUFFICIENT_SCOPE");
  const profile = await googleJson("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + token.access_token } });
  if (!verifiedGoogleIdentity(profile,user,config)) throw new Error("ACCOUNT_MISMATCH");
  return sealAccess(config,user,token.access_token,token.expires_in,Date.now(),feature);
}

export type AgendaEvent = { key: string; title: string; calendar: string; start: string; end: string; allDay: boolean };
export function parseEvents(payload: unknown, calendar: CalendarRef): { events: AgendaEvent[]; limited: boolean } {
  const data = record(payload);
  if (!data || !Array.isArray(data.items)) throw new Error("INVALID_CALENDAR_RESPONSE");
  const events: AgendaEvent[] = [];
  for (const raw of data.items.slice(0,50)) {
    const event = record(raw), start = record(event?.start), end = record(event?.end);
    if (!event || event.status === "cancelled" || typeof event.id !== "string" || !start || !end) continue;
    const allDay = typeof start.date === "string" && typeof end.date === "string";
    const s = allDay ? start.date : start.dateTime, e = allDay ? end.date : end.dateTime;
    if (typeof s !== "string" || typeof e !== "string" || !Number.isFinite(Date.parse(s)) || !Number.isFinite(Date.parse(e))) continue;
    const privateShared = calendar.id !== "primary" && ["private","confidential"].includes(String(event.visibility));
    events.push({ key: calendar.label + ":" + event.id, calendar: calendar.label, title: privateShared ? "Optaget" : typeof event.summary === "string" ? event.summary.slice(0,180) : "Aftale", start: s, end: e, allDay });
  }
  return { events, limited: typeof data.nextPageToken === "string" };
}
export async function readAgenda(config: WorkspaceConfig, accessToken: string, now = new Date()) {
  const end = new Date(now.getTime() + 7 * 86400_000);
  const results = await Promise.allSettled(config.calendars.map(async calendar => {
    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(calendar.id) + "/events");
    url.search = new URLSearchParams({ timeMin: now.toISOString(), timeMax: end.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "50", timeZone: "Europe/Copenhagen", fields: "items(id,summary,start,end,visibility,status),nextPageToken" }).toString();
    const payload = await googleJson(url, { headers: { Authorization: "Bearer " + accessToken } });
    return parseEvents(payload,calendar);
  }));
  return {
    events: results.flatMap(r=>r.status==="fulfilled"?r.value.events:[]).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)),
    unavailable: config.calendars.filter((_,i)=>results[i].status==="rejected").map(c=>c.label),
    limited: results.some(r=>r.status==="fulfilled" && r.value.limited)
  };
}

/** Construct an unsent plain-text MIME draft. Only the authenticated user's mailbox is used. */
export type DraftInput = { recipient: string; subject: string; body: string };
const singleMailbox = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/;
export function buildDraftMime(from: string, input: DraftInput) {
  const recipient=input.recipient.trim(), subject=input.subject.trim(), body=input.body;
  if (!singleMailbox.test(from) || from.length>254 || (recipient && (!singleMailbox.test(recipient) || recipient.length>254)) || !subject || subject.length>160 || /[\r\n\0]/.test(input.subject) || !body.trim() || body.length>6000 || /\0/.test(body)) throw new Error("INVALID_DRAFT");
  // RFC 2047 encoded words stay short, including non-ASCII names.
  const words: string[] = []; let word="";
  const flush=()=>{if(word){words.push("=?UTF-8?B?"+Buffer.from(word,"utf8").toString("base64")+"?=");word="";}};
  for(const char of subject){if(Buffer.byteLength(word+char,"utf8")>42)flush();word+=char;}flush();
  const body64=Buffer.from(body.replace(/\r\n|\r|\n/g,"\r\n"),"utf8").toString("base64");
  const lines=["From: "+from,...(recipient?["To: "+recipient]:[]),"Subject: "+words.join("\r\n "), "MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",""+(body64.match(/.{1,76}/g)??[]).join("\r\n")];
  return Buffer.from(lines.join("\r\n"),"utf8").toString("base64url");
}
export async function createGmailDraft(config:WorkspaceConfig,user:WorkspaceUser,accessToken:string,input:DraftInput) {
  if (!featureAvailable(config,"gmail") || !eligibleUser(user,config)) throw new Error("NOT_ALLOWED");
  const raw=buildDraftMime(expectedGoogleEmail(user,config)!,input);
  const draft=record(await googleJson("https://gmail.googleapis.com/gmail/v1/users/me/drafts",{
    method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},body:JSON.stringify({message:{raw}})
  }));
  if(typeof draft?.id!=="string" || !draft.id)throw new Error("DRAFT_OUTCOME_UNCERTAIN");
  return true;
}
