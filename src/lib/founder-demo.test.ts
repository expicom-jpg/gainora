import { describe, expect, it } from "vitest";
import { canViewFounderDemo } from "./founder-demo";
describe("founder demonstration visibility", () => {
 const id = "verified-founder-id";
 const user = { id, email_confirmed_at: "2026-12-13T12:00:00Z" };
 it("permits only the configured verified Auth identity", () => expect(canViewFounderDemo(user, id)).toBe(true));
 it("rejects other or unverified accounts", () => {
  expect(canViewFounderDemo({...user,id:"other"},id)).toBe(false);
  expect(canViewFounderDemo({...user,email_confirmed_at:null},id)).toBe(false);
 });
 it("fails closed without an explicit configured account", () => {
  expect(canViewFounderDemo(user,"")).toBe(false);
  expect(canViewFounderDemo({email_confirmed_at:user.email_confirmed_at},id)).toBe(false);
 });
});
