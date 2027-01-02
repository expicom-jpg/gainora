'use client';
import {useState} from 'react';
import type {CompanyCard} from '@/lib/sales/crm-company-card';

export default function CompanyCardForm({leadId,initial,demoSave}:{leadId:string;initial:CompanyCard;demoSave?:(card:CompanyCard)=>'saved'|'conflict'|'invalid'}){
  const [card,setCard]=useState(initial),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[conflict,setConflict]=useState(false);
  async function save(){
    if(saving||conflict)return;
    setSaving(true);setMessage('');
    try{
      let outcome:string;
      if(demoSave)outcome=demoSave(card);
      else {const r=await fetch('/api/sales/crm/company-card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({leadId,...card}),cache:'no-store'});const j=await r.json();outcome=r.ok?j.outcome:j.outcome==='conflict'||j.outcome==='invalid'?j.outcome:'uncertain';}
      if(outcome==='saved'){setCard(c=>({...c,revision:c.revision+1}));setMessage(demoSave?'Testkortet er gemt i denne visning.':'Virksomhedskortet er gemt.');}
      else if(outcome==='conflict'){setConflict(true);setMessage('Kortet er ændret af en anden. Kopiér eventuelle rettelser, og genindlæs siden før et nyt forsøg.');}
      else if(outcome==='invalid')setMessage('Kontrollér felterne.');
      else {setConflict(true);setMessage('Kunne ikke bekræfte lagring. Kopiér eventuelle rettelser, og genindlæs kortet før et nyt forsøg.');}
    }catch{setConflict(true);setMessage('Kunne ikke bekræfte lagring. Kopiér eventuelle rettelser, og genindlæs kortet før et nyt forsøg.');}
    finally{setSaving(false);}
  }
  return <form className="form-grid" onSubmit={e=>{e.preventDefault();void save();}}>
    <p className="notice">{demoSave?'Kun fiktive testoplysninger. Rettelser holdes kun i denne åbne demo; de gemmes ikke på en server.':'Kun syntetiske testoplysninger. Indtast ikke rigtige kontaktpersoner, følsomme oplysninger eller regnskabsdata i dette pilotmiljø.'}</p>
    <fieldset disabled={saving||conflict} style={{border:0,padding:0,margin:0}} className="form-grid">
      <label className="field">Kontaktperson<input maxLength={120} value={card.contact_name} onChange={e=>setCard(c=>({...c,contact_name:e.target.value}))}/></label>
      <label className="field">E-mail<input type="email" maxLength={254} value={card.contact_email} onChange={e=>setCard(c=>({...c,contact_email:e.target.value}))}/></label>
      <label className="field">Telefon<input type="tel" maxLength={40} value={card.contact_phone} onChange={e=>setCard(c=>({...c,contact_phone:e.target.value}))}/></label>
      <label className="field">Næste møde<input type="date" value={card.next_meeting??''} onChange={e=>setCard(c=>({...c,next_meeting:e.target.value||null}))}/></label>
      <label className="field">Noter<textarea rows={4} maxLength={2000} value={card.notes} onChange={e=>setCard(c=>({...c,notes:e.target.value}))}/></label>
      <button type="submit" disabled={saving||conflict}>{saving?'Gemmer…':'Gem virksomhedskort'}</button>
    </fieldset>
    {message&&<p role="status">{message}</p>}
  </form>;
}
