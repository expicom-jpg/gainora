import { describe, expect, it } from "vitest";
import { canViewFounderDemo } from "./founder-demo";
describe("founder demonstration visibility", () => {
 const email = "founder@gainora.dk";
 const user = {email, email_confirmed_at: "2026-12-13T12:00:00Z"};
 it("permits the explicitly allowed verified account", () => expect(canViewFounderDemo(user, email)).toBe(true));
 it("rejects other or unverified accounts", () => {
  expect(canViewFounderDemo({...user,email:"other@gainora.dk"},email)).toBe(false);
  expect(canViewFounderDemo({...user,email_confirmed_at:null},email)).toBe(false);
 });
 it("fails closed without a configured firm account", () => {
  expect(canViewFounderDemo(user,"")).toBe(false);
  expect(canViewFounderDemo({...user,email:"person@example.com"},"person@example.com")).toBe(false);
 });
});
