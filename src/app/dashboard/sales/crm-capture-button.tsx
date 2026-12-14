"use client";
import {useState} from "react";
const texts:Record<string,string>={
  saved:"Virksomheden er gemt i test-CRM.",already_saved:"Virksomheden er allerede gemt hos din sælgerkonto.",
  unavailable:"Virksomheden kan ikke registreres. Kontroller CVR-opslaget.",limit_reached:"Du har nået grænsen på 20 aktive virksomheder.",
  invalid:"CVR-opslaget kunne ikke valideres.",not_authorized:"Din sælgerkonto er ikke godkendt til CRM.",
  uncertain:"Resultatet kunne ikke bekræftes. Kontrollér CRM, før du prøver igen."
};
export default function CrmCaptureButton({cvr,enabled}:{cvr:string;enabled:boolean}){
  const [pending,setPending]=useState(false),[message,setMessage]=useState("");
  async function capture(){
    if(!enabled||pending)return;setPending(true);setMessage("");
    try{
      const res=await fetch("/api/sales/crm/capture",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cvr}),cache:"no-store"});
      const json=await res.json();setMessage(texts[json.outcome]??texts.uncertain);
    }catch{setMessage(texts.uncertain);}finally{setPending(false);}
  }
  return <div style={{marginTop:12}}>
    <button type="button" disabled={!enabled||pending} onClick={capture}>{pending?"Kontrollerer og gemmer…":"Gem virksomhed i CRM"}</button>
    {!enabled&&<p className="muted">Afventer godkendt separat CRM-testdatabase og verificeret sælgerkonto. Ingen data gemmes.</p>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
