"use client";

import { useState, type FormEvent } from "react";
import { TEMPLATE_OPTIONS,salesTemplate,type TemplateId,type TemplateFields } from "@/lib/workspace/sales-templates";

export default function DraftForm({connected}:{connected:boolean}){
  const [template,setTemplate]=useState<TemplateId>("first");
  const [fields,setFields]=useState<TemplateFields>({name:"",company:"",topic:"",time:""});
  const [recipient,setRecipient]=useState("");
  const [status,setStatus]=useState("");
  const [saving,setSaving]=useState(false);
  const draft=salesTemplate(template,fields);
  const change=(key:keyof TemplateFields,value:string)=>setFields(old=>({...old,[key]:value}));
  async function copy(text:string){try{await navigator.clipboard.writeText(text);setStatus("Kopieret.");}catch{setStatus("Kunne ikke kopiere automatisk. Markér og kopier teksten manuelt.");}}
  function submit(event:FormEvent<HTMLFormElement>){if(!connected||saving){event.preventDefault();return;}if(!fields.name.trim()||!fields.company.trim()||!fields.time.trim()||(template!=="pilot"&&!fields.topic.trim())){event.preventDefault();setStatus("Udfyld alle relevante pladsholdere først.");return;}setSaving(true);}
  return <section id="sales-drafts" className="card" style={{marginTop:18}}>
    <h2>Genbrugelige salgskladder</h2>
    <p className="muted">Tilpas modtager, navn, virksomhed, samtaleemne og tidspunkt. Teksten afsluttes uden signatur, så den personlige firmaprofil kan bruges i Gmail.</p>
    <form method="post" action="/api/workspace/google/draft" onSubmit={submit}>
      <label>Skabelon <select value={template} onChange={e=>setTemplate(e.target.value as TemplateId)}>{TEMPLATE_OPTIONS.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <label>Modtagers mail (valgfri) <input name="recipient" type="email" value={recipient} maxLength={254} onChange={e=>setRecipient(e.target.value)}/></label>
      <label>Navn <input value={fields.name} maxLength={60} onChange={e=>change("name",e.target.value)}/></label>
      <label>Virksomhed <input value={fields.company} maxLength={70} onChange={e=>change("company",e.target.value)}/></label>
      <label>Emne fra samtalen <input value={fields.topic} maxLength={180} onChange={e=>change("topic",e.target.value)}/></label>
      <label>Forslag til mødetid <input value={fields.time} maxLength={90} onChange={e=>change("time",e.target.value)}/></label>
      <label>Emnelinje <input name="subject" value={draft.subject} readOnly/></label>
      <label>Mailtekst <textarea name="body" rows={12} value={draft.body} readOnly/></label>
      <button type="button" onClick={()=>copy(draft.subject)}>Kopiér emne</button>{" "}
      <button type="button" onClick={()=>copy(draft.body)}>Kopiér mailtekst</button>{" "}
      {connected&&<button type="submit" disabled={saving}>{saving?"Gemmer...":"Gem udkast i min Gmail (sender ikke)"}</button>}
      <p role="status" className="muted">{status}</p>
    </form>
    {!connected&&<p>Du kan bruge skabelonerne med kopiering nu. Tilslut Gmail for at gemme direkte i din egen postkasse.</p>}
  </section>;
}
