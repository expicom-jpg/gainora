export type CompanyCard = { contact_name:string; contact_email:string; contact_phone:string; notes:string; next_meeting:string|null; revision:number };
export const validLeadId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const companyCardsEnabled=(env:Record<string,string|undefined>=process.env)=>env.VERCEL_ENV==='preview'&&env.NEXT_PUBLIC_APP_ENV==='staging'&&env.REAL_CUSTOMER_DATA_READY==='false'&&env.CRM_COMPANY_CARDS_SYNTHETIC==='true';
const limits={contact_name:120,contact_email:254,contact_phone:40,notes:2000} as const;
function dateValid(value:unknown):value is string|null {
  if(value===null)return true;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function readCompanyCard(v:unknown):CompanyCard|null {
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const x=v as Record<string,unknown>;
  if(!Object.entries(limits).every(([k,n])=>typeof x[k]==='string'&&(x[k] as string).length<=n)||!dateValid(x.next_meeting)||!Number.isInteger(x.revision)||Number(x.revision)<0||Number(x.revision)>=2147483647)return null;
  return {contact_name:x.contact_name as string,contact_email:x.contact_email as string,contact_phone:x.contact_phone as string,notes:x.notes as string,next_meeting:x.next_meeting as string|null,revision:x.revision as number};
}
export function readCompanyCardInput(v:unknown):{leadId:string;card:CompanyCard}|null {
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const x=v as Record<string,unknown>;
  if(Object.keys(x).length!==7||Object.keys(x).some(k=>!['leadId','contact_name','contact_email','contact_phone','notes','next_meeting','revision'].includes(k))||!validLeadId(x.leadId))return null;
  const card=readCompanyCard(x);
  if(!card||card.contact_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.contact_email))return null;
  return {leadId:x.leadId,card};
}
