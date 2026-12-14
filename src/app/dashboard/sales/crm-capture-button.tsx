"use client";
import {useState} from "react";
import type {SellerOption} from "@/lib/sales/crm-capture";
const texts:Record<string,string>={
  saved:"Virksomheden er gemt i test-CRM.",already_saved:"Virksomheden er allerede gemt hos din sælgerkonto.",
  unavailable:"Virksomheden kan ikke registreres. Kontroller CVR-opslaget.",limit_reached:"Du har nået grænsen på 20 aktive virksomheder.",
  invalid:"CVR-opslaget kunne ikke valideres.",not_authorized:"Din sælgerkonto er ikke godkendt til CRM.",
  uncertain:"Resultatet kunne ikke bekræftes. Kontrollér CRM, før du prøver igen."
};
export default function CrmCaptureButton({cvr,enabled,sellers,salesperson}:{cvr:string;enabled:boolean;sellers:SellerOption[];salesperson:boolean}){
  const [pending,setPending]=useState(false),[message,setMessage]=useState(""),[sellerId,setSellerId]=useState("");
  const options=enabled?sellers:salesperson?[{id:"demo-morten",name:"Morten (demo)"}]:[{id:"demo-shaddie",name:"Shaddie (demo)"},{id:"demo-morten",name:"Morten (demo)"}];
  const canSave=enabled&&sellers.some(s=>s.id===sellerId);
  async function capture(){
    if(!canSave||pending)return;setPending(true);setMessage("");
    try{
      const res=await fetch("/api/sales/crm/capture",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cvr,sellerId}),cache:"no-store"});
      const json=await res.json();setMessage(texts[json.outcome]??texts.uncertain);
    }catch{setMessage(texts.uncertain);}finally{setPending(false);}
  }
  return <div style={{marginTop:12}}>
    <label htmlFor="crm-seller">Ansvarlig sælger</label>{" "}
    <select id="crm-seller" value={sellerId} onChange={e=>{setSellerId(e.target.value);setMessage("");}} disabled={pending}>
      <option value="">Vælg sælger</option>{options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>{" "}
    <button type="button" disabled={!canSave||pending} onClick={capture}>{pending?"Kontrollerer og gemmer…":"Gem virksomhed i CRM"}</button>
    {!enabled&&<p className="muted">Demovalg – afventer godkendt separat CRM-testdatabase og verificerede sælgerkonti. Ingen data gemmes.</p>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
