// Explicit preview-only Morten identity binding. Never grants any production or administrative privileges.
type Viewer={id?:string|null;email?:string|null;email_confirmed_at?:string|null};
export function canViewSalesDemo(user:Viewer,env:Record<string,string|undefined>=process.env):boolean {
  const id=env.GAINORA_SALES_DEMO_USER_ID?.trim();
  return !!(env.VERCEL_ENV==="preview" && env.NEXT_PUBLIC_APP_ENV==="staging" && env.REAL_CUSTOMER_DATA_READY==="false" &&
    id && user.id===id && user.email_confirmed_at && user.email?.toLowerCase()==="morten@gainora.dk");
}
