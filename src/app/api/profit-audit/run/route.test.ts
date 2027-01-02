import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ user: vi.fn(), client: vi.fn(), rows: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.user }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.client }));
vi.mock("@/lib/profit-audit/load-rows", () => ({ loadFinancialRows: mocks.rows }));
import { POST } from "./route";
import { GET } from "../detail/route";

const organizationId = "00000000-0000-4000-8000-000000000001";
const importId = "00000000-0000-4000-8000-000000000002";
const from = vi.fn();
const rpc = vi.fn();
const client = { from, rpc };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ id: "test-user" });
  mocks.client.mockResolvedValue(client);
});

describe("audit endpoint input failures", () => {
  it.each([
    ["no_rows", 404], ["import_too_large", 413], ["audit_invalid_amount", 422],
    ["audit_rows_incomplete", 409], ["audit_rows_changed", 409],
    ["database_unavailable", 500]
  ])("both endpoints reject %s without mutating findings", async (message, status) => {
    mocks.rows.mockRejectedValue(new Error(String(message)));
    const run = await POST(new NextRequest("http://localhost/api/profit-audit/run", {
      method: "POST", body: JSON.stringify({ organizationId, importId }),
      headers: { "content-type": "application/json" }
    }));
    const detail = await GET(new NextRequest(`http://localhost/api/profit-audit/detail?organizationId=${organizationId}&importId=${importId}`));
    expect(run.status).toBe(status);
    expect(detail.status).toBe(status);
    expect(from).not.toHaveBeenCalled();
    expect(mocks.rows).toHaveBeenCalledWith(client, organizationId, importId);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("audit persistence contract", () => {
  const request = () => new NextRequest("http://localhost/api/profit-audit/run", {
    method: "POST",
    body: JSON.stringify({ organizationId, importId }),
    headers: { "content-type": "application/json" }
  });

  beforeEach(() => {
    mocks.rows.mockResolvedValue([
      { account: "Salg", description: "Syntetisk januar", amount: 800, transactionDate: "2026-01-15" },
      { account: "Salg", description: "Syntetisk februar", amount: 400, transactionDate: "2026-02-15" },
      { account: "Vareindkøb", description: "Syntetisk vareforbrug", amount: -300, transactionDate: "2026-01-15" },
      { account: "Løn", description: "Syntetisk løn", amount: -180, transactionDate: "2026-02-15" },
      { account: "Husleje", description: "Syntetisk husleje", amount: -120, transactionDate: "2026-02-15" }
    ]);
  });

  it("binds the computed findings and row count to the tenant and import", async () => {
    rpc.mockResolvedValue({ data: [{
      id: "saved-finding", finding_type: "financial_summary", status: "accepted",
      title: "Økonomisk baseline", description: "Gemt baseline", estimated_annual_value: null
    }], error: null });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("persist_profit_audit", {
      target_org: organizationId,
      target_import: importId,
      input_row_count: 5,
      proposed_findings: [
        expect.objectContaining({ findingType: "financial_summary", description: expect.stringMatching(/1\.200.*600.*600.*50,0/u) }),
        expect.objectContaining({ findingType: "cost_concentration", description: expect.stringMatching(/120.*20,0/u) }),
        expect.objectContaining({ findingType: "people_capacity", description: expect.stringMatching(/180.*15,0/u) }),
        expect.objectContaining({ findingType: "purchasing_margin", description: expect.stringMatching(/300.*25,0/u) }),
        expect.objectContaining({ findingType: "fixed_costs", description: expect.stringMatching(/120/u) })
      ]
    });
    const body = await response.json();
    expect(body.analysis).toMatchObject({ revenue: 1200, costs: 600, profit: 600, marginPct: 50 });
    expect(body.findings).toEqual([{
      id: "saved-finding", findingType: "financial_summary", title: "Økonomisk baseline",
      description: "Gemt baseline", status: "accepted", estimatedAnnualValue: null
    }]);
  });

  it.each([
    [{ message: "audit_rows_changed" }, 409, "audit_rows_changed"],
    [{ code: "42501", message: "denied" }, 403, "forbidden"]
  ] as const)("returns a persistence error without reporting success", async (error, status, message) => {
    rpc.mockResolvedValue({ data: null, error });
    const response = await POST(request());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message });
  });
});
