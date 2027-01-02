'use client';
import {useState} from 'react';
import CompanyCardForm from '../dashboard/sales/company-card-form';
import type {CompanyCard} from '@/lib/sales/crm-company-card';

type DemoRow={id:string;company:string;stage:string;priority:string;nextStep:string};
type DemoRecord={card:CompanyCard;pilot:boolean};
const empty=():CompanyCard=>({contact_name:'',contact_email:'',contact_phone:'',notes:'',next_meeting:null,revision:0});

export default function DemoCrmWorkspace({rows,visibleIds}:{rows:DemoRow[];visibleIds:string[]}){
  const [records,setRecords]=useState<Record<string,DemoRecord>>(()=>Object.fromEntries(rows.map(r=>[r.id,{card:empty(),pilot:false}])));
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[selected,setSelected]=useState('');
  const candidates=[...rows,{id:'demo-5',company:'Demo E · Café',stage:'Ny',priority:'Ikke vurderet',nextStep:'Book et demomøde'}];
  const code=(id:string)=>`DEMO-${id.split('-').at(-1)?.padStart(3,'0')}`;
  const matches=search?candidates.filter(r=>`${r.company} ${code(r.id)}`.toLowerCase().includes(search.toLowerCase())):[];
  const current=candidates.find(r=>r.id===selected),record=current?records[current.id]:undefined;
  const saveCompany=(id:string,pilot:boolean)=>setRecords(old=>({...old,[id]:{card:old[id]?.card??empty(),pilot:pilot||old[id]?.pilot||false}}));
  const saveCard=(id:string,card:CompanyCard):'saved'|'conflict'=>{
    if(!records[id]||records[id].card.revision!==card.revision)return 'conflict';
    setRecords(old=>({...old,[id]:{...old[id],card:{...card,revision:card.revision+1}}}));return 'saved';
  };
  return <>
    <p className="notice">Test CRM-flowet med demoemner. Ingen live CVR-søgning, CRM-lagring, kontakt eller kundedata. Alt nulstilles ved genindlæsning.</p>
    <form className="actions" onSubmit={e=>{e.preventDefault();setSearch(query.trim());}}><label className="field" style={{flex:1,minWidth:160}}>Søg fiktiv virksomhed<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Demo E eller DEMO-005" maxLength={60}/></label><button type="submit">Søg demo</button></form>
    {search&&<div className="actions" style={{marginTop:12}}>{matches.length===0?<p>Ingen demoemner fundet.</p>:matches.map(r=><button type="button" className="secondary" key={r.id} onClick={()=>setSelected(r.id)}>{r.company} · {code(r.id)}</button>)}</div>}
    {current&&<section className="card" style={{marginTop:16}} aria-label="Fiktivt virksomhedskort">
      <h3>{current.company}</h3><p>{code(current.id)} · Fiktiv virksomhed</p>
      {!record?<button type="button" onClick={()=>saveCompany(current.id,false)}>Gem virksomhed i demo-CRM · Morten</button>:<><p>Ansvarlig sælger: Morten (demo) · Pilotemne: {record.pilot?'Ja':'Nej'}</p><CompanyCardForm key={current.id} leadId={current.id} initial={record.card} demoSave={card=>saveCard(current.id,card)}/></>}
      <button type="button" className="secondary" onClick={()=>saveCompany(current.id,true)} disabled={!!record?.pilot}>Gem som pilotemne (demo)</button>
    </section>}
    <p style={{marginTop:16}}>Demo-pilotemner: {Object.values(records).filter(r=>r.pilot).length} / 5</p>
    <div className="table-wrap" style={{marginTop:16}}><table className="table"><thead><tr><th>Fiktiv virksomhed</th><th>Fase</th><th>Prioritet</th><th>Næste skridt</th></tr></thead><tbody>
      {candidates.filter(r=>records[r.id]&&(visibleIds.includes(r.id)||r.id==='demo-5')).map(r=><tr key={r.id}><td><button className="secondary" type="button" onClick={()=>setSelected(r.id)}>{r.company}</button></td><td>{r.stage}</td><td><span className="status">{r.priority}</span></td><td>{r.nextStep}</td></tr>)}
    </tbody></table></div>
  </>;
}
