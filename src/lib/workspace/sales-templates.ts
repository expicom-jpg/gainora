export const TEMPLATE_OPTIONS = [
  { id:"first", label:"Tak for samtalen" },
  { id:"pilot", label:"Pilotinvitation" },
  { id:"meeting", label:"Mødebooking" },
  { id:"followup", label:"Opfølgning" }
] as const;
export type TemplateId = typeof TEMPLATE_OPTIONS[number]["id"];
export type TemplateFields = { name:string; company:string; topic:string; time:string };
const clean=(value:string,fallback:string,max:number)=>value.replace(/[\r\n\0]/g," ").trim().slice(0,max)||fallback;
export function salesTemplate(id:TemplateId,fields:TemplateFields){
  const person=clean(fields.name,"[NAVN]",60), company=clean(fields.company,"[VIRKSOMHED]",70), topic=clean(fields.topic,"[EMNE]",180), time=clean(fields.time,"[DAG/TID]",90);
  switch(id){
    case "first":return {subject:"Tak for samtalen – Gainora og "+company,body:"Hej "+person+",\n\nTak for en god samtale om "+company+". Som aftalt sender jeg lidt mere om Gainora.\n\nVi hjælper virksomheder med at skabe økonomisk overblik, identificere forbedringsmuligheder og omsætte dem til dokumenterbare handlinger.\n\nJeg foreslår en kort, uforpligtende samtale om "+topic+". Passer "+time+"?\n"};
    case "pilot":return {subject:"Mulighed for at blive pilotvirksomhed hos Gainora",body:"Hej "+person+",\n\nTak for vores dialog. Vi klargør Gainora til et begrænset antal pilotvirksomheder og vil gerne undersøge, om "+company+" kunne være et godt match.\n\nVi aftaler omfang, datagrundlag og vilkår, før vi går i gang. Har du lyst til en kort, uforpligtende gennemgang? Jeg foreslår "+time+".\n"};
    case "meeting":return {subject:"Forslag til kort møde om Gainora",body:"Hej "+person+",\n\nSom aftalt vil jeg gerne foreslå et kort møde om "+company+" og "+topic+". Vi gennemgår jeres behov og viser, hvordan Gainora kan hjælpe med at omsætte økonomiske data til handling.\n\nJeg foreslår "+time+". Mødet tager cirka 30 minutter og er uforpligtende. Passer det?\n"};
    case "followup":return {subject:"Kort opfølgning på vores samtale",body:"Hej "+person+",\n\nJeg vil blot følge op på vores samtale om Gainora og "+topic+". Hvis det stadig er relevant for "+company+", vil jeg meget gerne aftale et næste skridt.\n\nPasser "+time+"? Hvis timingen ikke er rigtig, er det naturligvis helt i orden.\n"};
  }
}
