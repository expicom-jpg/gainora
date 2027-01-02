import {NextRequest} from 'next/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {POST} from './route';
const f=vi.hoisted(()=>({getUser:vi.fn(),rpc:vi.fn(),createClient:vi.fn()}));
vi.mock('@/lib/supabase/server',()=>({createSupabaseServerClient:async()=>({auth:{getUser:f.getUser}})}));
vi.mock('@supabase/supabase-js',()=>({createClient:f.createClient}));
const a='00000000-0000-4000-8000-000000000311',id='00000000-0000-4000-8000-000000000411';
const origin='https://synthetic-crm-fixture.vercel.app';
const payload={leadId:id,contact_name:'Synthetic Contact',contact_email:'test@example.invalid',contact_phone:'00000000',notes:'Synthetic follow-up',next_meeting:'2027-01-05',revision:0};
function req(v:unknown,host=origin,from=origin){return new NextRequest(host+'/api/sales/crm/company-card',{method:'POST',headers:{'Content-Type':'application/json',origin:from},body:JSON.stringify(v)});}
beforeEach(()=>{
  vi.resetAllMocks();
  for(const [k,v] of Object.entries({VERCEL_ENV:'preview',NEXT_PUBLIC_APP_ENV:'staging',REAL_CUSTOMER_DATA_READY:'false',CRM_LIVE_ENABLED:'true',CRM_COMPANY_CARDS_SYNTHETIC:'true',CVR_API_KEY:'synthetic',CRM_LIVE_DB_URL:'https://syntheticcrmfixture.supabase.co',NEXT_PUBLIC_SUPABASE_URL:'https://syntheticauthfixture.supabase.co',CRM_LIVE_DB_SERVICE_KEY:'sb_secret_synthetic_never_sent',CRM_CAPTURE_ORIGIN:origin,CRM_CAPTURE_ALLOWED_USER_IDS:a}))vi.stubEnv(k,v);
  f.getUser.mockResolvedValue({data:{user:{id:a,email_confirmed_at:'2027-01-02T00:00:00Z'}},error:null});
  f.createClient.mockReturnValue({rpc:f.rpc});f.rpc.mockResolvedValue({data:'saved',error:null});
});
afterEach(()=>vi.unstubAllEnvs());
describe('synthetic company card write route',()=>{
  it('uses the verified actor and separate CRM RPC, no-store',async()=>{
    const r=await POST(req(payload));expect(r.status).toBe(200);expect(await r.json()).toEqual({outcome:'saved'});expect(r.headers.get('cache-control')).toBe('no-store');
    expect(f.rpc).toHaveBeenCalledWith('crm_save_company_card',{p_actor:a,p_lead:id,p_revision:0,p_contact_name:payload.contact_name,p_contact_email:payload.contact_email,p_contact_phone:payload.contact_phone,p_notes:payload.notes,p_next_meeting:payload.next_meeting});
    expect(f.createClient.mock.calls[0][0]).toBe('https://syntheticcrmfixture.supabase.co');
  });
  it.each(['CRM_COMPANY_CARDS_SYNTHETIC','CRM_LIVE_ENABLED','VERCEL_ENV','NEXT_PUBLIC_APP_ENV','REAL_CUSTOMER_DATA_READY'])('fails closed with unsafe %s',async key=>{
    vi.stubEnv(key,key==='REAL_CUSTOMER_DATA_READY'?'true':'disabled');expect((await POST(req(payload))).status).toBe(403);expect(f.createClient).not.toHaveBeenCalled();
  });
  it('denies foreign origin and spoofed actor',async()=>{
    expect((await POST(req(payload,origin,'https://attacker.invalid'))).status).toBe(403);
    expect((await POST(req({...payload,p_actor:a}))).status).toBe(400);expect(f.createClient).not.toHaveBeenCalled();
  });
  it('rejects unverified and non-allowlisted identity',async()=>{
    f.getUser.mockResolvedValue({data:{user:{id:a,email_confirmed_at:null}},error:null});expect((await POST(req(payload))).status).toBe(403);
    f.getUser.mockResolvedValue({data:{user:{id:id,email_confirmed_at:'2027-01-02'}},error:null});expect((await POST(req(payload))).status).toBe(403);expect(f.createClient).not.toHaveBeenCalled();
  });
  it.each([{contact_email:'invalid'},{notes:'a'.repeat(2001)},{leadId:'invalid'},{revision:-1},{next_meeting:'2027-02-31'}])('rejects invalid input',async v=>{expect((await POST(req({...payload,...v}))).status).toBe(400);expect(f.createClient).not.toHaveBeenCalled();});
  it('returns generic denial and conflict and never reports an uncertain write as saved',async()=>{
    for(const [data,status] of [['unavailable',404],['conflict',409],['unexpected',503]] as const){f.rpc.mockResolvedValue({data,error:null});expect((await POST(req(payload))).status).toBe(status);}
  });
});
