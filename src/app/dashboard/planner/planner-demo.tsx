"use client";
import { useState, type FormEvent } from "react";

type Day = { date: string; label: string };
type DemoItem = { id: string; title: string; due_on: string; kind: "task" | "appointment"; starts_at: string; priority: boolean; completed: boolean };

export default function PlannerDemo({days}:{days:Day[]}) {
 const [items,setItems]=useState<DemoItem[]>([
  {id:"demo-1",title:"Gennemgå dagens salgsprioriteter (eksempel)",due_on:days[0].date,kind:"task",starts_at:"",priority:true,completed:false},
  {id:"demo-2",title:"Pilotopfølgning (eksempel)",due_on:days[1].date,kind:"appointment",starts_at:"10:00",priority:false,completed:false}
 ]);
 const [title,setTitle]=useState("");
 const [date,setDate]=useState(days[0].date);
 const [kind,setKind]=useState<DemoItem["kind"]>("task");
 const [time,setTime]=useState("");
 const [priority,setPriority]=useState(false);
 function add(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const trimmed=title.trim();
  if(!trimmed || trimmed.length>160 || !days.some(day=>day.date===date)) return;
  setItems(old=>[...old,{id:crypto.randomUUID(),title:trimmed,due_on:date,kind,starts_at:kind==="appointment"?time:"",priority,completed:false}]);
  setTitle("");setTime("");setPriority(false);
 }
 return <>
  <p role="status" className="notice">Mødedemo: den private planlægningsdatabase afventer aktivering. Punkterne nedenfor er fiktive, og ændringer gemmes kun på denne side indtil genindlæsning. Brug ikke rigtige kundeoplysninger.</p>
  <div className="planner-grid">
   <div className="planner-days">{days.map((day,index)=>{
    const entries=items.filter(i=>i.due_on===day.date).sort((a,b)=>Number(b.priority)-Number(a.priority));
    return <section className="card" key={day.date}><h2>{index===0?"I dag · ":""}{day.label}</h2>
     {entries.length? <ul className="planner-items">{entries.map(item=><li className="planner-item" key={item.id}>
      <strong>{item.title}</strong><small className="muted">{item.kind==="appointment"?"Aftale":"Opgave"}{item.starts_at&&" · "+item.starts_at}{item.priority&&" · Høj prioritet"}{item.completed&&" · Færdig"}</small>
      <div className="planner-actions">{item.kind==="task"&&<button type="button" className="secondary" onClick={()=>setItems(old=>old.map(i=>i.id===item.id?{...i,completed:!i.completed}:i))}>{item.completed?"Genåbn":"Markér færdig"}</button>}
       <button type="button" className="secondary" onClick={()=>setItems(old=>old.filter(i=>i.id!==item.id))}>Fjern</button></div></li>)}</ul>:<p className="muted">Ingen punkter</p>}
    </section>;
   })}</div>
   <section className="card"><h2>Tilføj et demonstrationspunkt</h2>
    <form onSubmit={add}>
     <label className="field">Titel<input value={title} onChange={e=>setTitle(e.target.value)} required maxLength={160} placeholder="Fiktiv opgave"/></label>
     <label className="field">Type<select value={kind} onChange={e=>setKind(e.target.value==="appointment"?"appointment":"task")}><option value="task">Opgave</option><option value="appointment">Aftale</option></select></label>
     <label className="field">Dato<select value={date} onChange={e=>setDate(e.target.value)}>{days.map(day=><option key={day.date} value={day.date}>{day.label}</option>)}</select></label>
     {kind==="appointment"&&<label className="field">Tidspunkt<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>}
     <label><input type="checkbox" checked={priority} onChange={e=>setPriority(e.target.checked)}/> Høj prioritet</label>
     <p><button type="submit">Tilføj demo-punkt</button></p>
    </form>
   </section>
  </div>
 </>;
}
