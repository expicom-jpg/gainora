import {describe,expect,it} from "vitest";
import {loginDestination,workbenchLoginTarget} from "./login-destination";
describe("bounded login return destinations",()=>{
  it("preserves an explicitly requested workbench",()=>{
    expect(loginDestination("?next=workbench-sales")).toBe("/workbench-preview?view=sales");
    expect(loginDestination("?next=workbench-founder")).toBe("/workbench-preview?view=founder");
    expect(loginDestination("?next=workbench-default")).toBe("/workbench-preview");
    expect(workbenchLoginTarget("founder")).toBe("workbench-founder");
    expect(workbenchLoginTarget(["founder"])).toBe("workbench-default");
  });
  it.each(["","?next=https://evil.invalid","?next=//evil.invalid","?next=%2Fdashboard%2Ffounder","?next=workbench-sales&next=workbench-founder"])("defaults safely for %s",query=>{
    expect(loginDestination(query)).toBe("/dashboard");
  });
});
