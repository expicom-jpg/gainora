import {describe,expect,it} from "vitest";
import {salesTemplate,TEMPLATE_OPTIONS} from "./sales-templates";
describe("sales templates",()=>{
  it("provides all four agreed templates without fixed customer facts or promises",()=>{
    for(const t of TEMPLATE_OPTIONS){const draft=salesTemplate(t.id,{name:"Demo",company:"Eksempel",topic:"økonomi",time:"mandag"});expect(draft.body).toContain("Hej Demo");expect(draft.body).toContain("Eksempel");expect(draft.body).not.toMatch(/gratis|seks måneder|sendt/i);}
  });
  it("clamps header inputs and removes newlines",()=>{
    const draft=salesTemplate("first",{name:"Demo",company:"Example\r\nBcc: hidden@example.org",topic:"økonomi",time:"mandag"});expect(draft.subject).not.toMatch(/[\r\n]/);
  });
});
