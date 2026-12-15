import{describe,it,expect}from"vitest";import{canViewSalesDemo}from"./sales-demo";import{canLookupCvr}from"./sales/cvr";
const env={VERCEL_ENV:"preview",NEXT_PUBLIC_APP_ENV:"staging",REAL_CUSTOMER_DATA_READY:"false",GAINORA_SALES_DEMO_USER_ID:"verified-sales",CVR_LOOKUP_ENABLED:"true",CVR_API_KEY:"synthetic"};
const user={id:"verified-sales",email:"morten@gainora.dk",email_confirmed_at:"2026-12-14"};
describe("verified salesperson preview",()=>{
 it("routes only verified Morten and enables read-only CVR",()=>{
   expect(canViewSalesDemo(user,env)).toBe(true);expect(canLookupCvr(user,env)).toBe(true);
   expect(canViewSalesDemo({...user,id:"different"},env)).toBe(false);
   expect(canLookupCvr({...user,id:"different"},env)).toBe(false);
   expect(canViewSalesDemo({...user,email:"other@gainora.dk"},env)).toBe(false);
   expect(canViewSalesDemo({...user,email_confirmed_at:null},env)).toBe(false);
   expect(canViewSalesDemo(user,{...env,VERCEL_ENV:"production"})).toBe(false);
   expect(canViewSalesDemo(user,{...env,REAL_CUSTOMER_DATA_READY:"true"})).toBe(false);
 });
});
