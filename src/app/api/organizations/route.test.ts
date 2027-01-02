import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), client: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.user }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.client }));

import { POST } from "./route";

const request = (body: string) =>
  new NextRequest("https://synthetic.invalid/api/organizations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ id: "synthetic-user" });
  mocks.client.mockResolvedValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ data: "synthetic-organization", error: null });
});

describe("organization onboarding", () => {
  it.each(["{", "", "  "])("returns 400 for unparseable body %j", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("authenticates before parsing the body", async () => {
    mocks.user.mockRejectedValue(new Error("UNAUTHENTICATED"));
    const req = request("{");
    const parse = vi.spyOn(req, "json");
    const response = await POST(req);
    expect(response.status).toBe(401);
    expect(parse).not.toHaveBeenCalled();
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("preserves field validation for a parsed body", async () => {
    const response = await POST(request('{"name":" "}'));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "invalid_request",
      details: { fieldErrors: { name: [expect.any(String)] } }
    });
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("creates an organization using the trimmed name", async () => {
    const response = await POST(request('{"name":"  Syntetisk A  "}'));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ organizationId: "synthetic-organization" });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("create_organization", { org_name: "Syntetisk A" });
  });

  it("keeps database failures distinguishable from invalid input", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("internal stub failure") });
    const response = await POST(request('{"name":"Syntetisk A"}'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "organization_create_failed" });
  });

  it("keeps unexpected body-read failures distinguishable from invalid JSON", async () => {
    const req = request("{}");
    vi.spyOn(req, "json").mockRejectedValue(new Error("internal body-read failure"));
    const response = await POST(req);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "organization_create_failed" });
    expect(mocks.client).not.toHaveBeenCalled();
  });
});
