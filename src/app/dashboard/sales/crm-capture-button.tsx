"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import type {SellerOption} from "@/lib/sales/crm-capture";
const texts:Record<string,string>={
  pilot_saved:"Virksomheden er registreret som pilotemne i CRM.",already_pilot:"Virksomheden er allerede registreret som pilotemne.",
  saved:"Virksomheden er gemt i CRM.",already_saved:"Virksomheden er allerede gemt hos din sælgerkonto.",
  unavailable:"Virksomheden kan ikke registreres. Kontroller CVR-opslaget.",limit_reached:"Du har nået grænsen på 20 aktive virksomheder.",
  invalid:"CVR-opslaget kunne ikke valideres.",not_authorized:"Din sælgerkonto er ikke godkendt til CRM.",
  uncertain:"Resultatet kunne ikke bekræftes. Kontrollér CRM, før du prøver igen."
};
export default function CrmCaptureButton({cvr,enabled,sellers}:{cvr:string;enabled:boolean;sellers:SellerOption[]}){
  const router=useRouter();
  const [pending,setPending]=useState(false),[message,setMessage]=useState(""),[sellerId,setSellerId]=useState(sellers.length===1?sellers[0].id:"");
  const options=enabled?sellers:[];
  const canSave=enabled&&sellers.some(s=>s.id===sellerId);
  async function capture(pilot:boolean){
    if(!canSave||pending)return;setPending(true);setMessage("");
    try{
      const res=await fetch("/api/sales/crm/capture",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cvr,sellerId,pilot}),cache:"no-store"});
      const json=await res.json();setMessage(texts[json.outcome]??texts.uncertain);if(res.ok&&["saved","already_saved","pilot_saved","already_pilot"].includes(json.outcome))router.push(`/dashboard/sales?companyCvr=${encodeURIComponent(cvr)}#company-card`);
    }catch{setMessage(texts.uncertain);}finally{setPending(false);}
  }
  return <div style={{marginTop:12}}>
    <label htmlFor="crm-seller">Ansvarlig sælger</label>{" "}
    <select id="crm-seller" value={sellerId} onChange={e=>{setSellerId(e.target.value);setMessage("");}} disabled={pending}>
      <option value="">Vælg sælger</option>{options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>{" "}
    <button type="button" disabled={!canSave||pending} onClick={()=>void capture(false)}>{pending?"Kontrollerer og gemmer…":"Gem og åbn virksomhedskort"}</button>
    <button type="button" disabled={!canSave||pending} onClick={()=>void capture(true)}>Gem som pilotemne og åbn</button>
    {!enabled&&<p className="muted">Afventer godkendt separat CRM-database og verificerede sælgerkonti. Ingen data gemmes.</p>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
