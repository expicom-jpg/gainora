import {describe, expect, it} from "vitest";
import {previewAgenda, formatAgendaStart} from "./agenda-preview";
import type {AgendaEvent} from "./google";
const event: AgendaEvent={key:"sample",title:"Syntetisk møde",calendar:"Salg",start:"2026-12-14T09:00:00Z",end:"2026-12-14T10:00:00Z",allDay:false};
describe("dashboard calendar preview",()=>{
  it("keeps the first five appointments and accurate remaining count without mutating input",()=>{
    const events=Array.from({length:8},(_,i)=>({...event,key:String(i)}));
    const result=previewAgenda({events,unavailable:[],limited:false});
    expect(result.events.map(e=>e.key)).toEqual(["0","1","2","3","4"]);
    expect(result.remaining).toBe(3);
    expect(events).toHaveLength(8);
  });
  it("preserves partial failures and truncation even when no events are fetched",()=>{
    expect(previewAgenda({events:[],unavailable:["Salg"],limited:true})).toEqual({events:[],remaining:0,unavailable:["Salg"],limited:true});
  });
  it("formats timed events in Copenhagen and all-day events without timezone shifts",()=>{
    expect(formatAgendaStart(event)).toContain("10.00");
    expect(formatAgendaStart({...event,start:"2026-12-14",allDay:true})).toContain("14.");
  });
});
