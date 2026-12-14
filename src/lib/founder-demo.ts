// Demo visibility only. This does not grant any platform administration privilege.
export function canViewFounderDemo(user: {email?: string | null; email_confirmed_at?: string | null}, allowed = process.env.GAINORA_FOUNDER_DEMO_EMAIL): boolean {
  const email = user.email?.trim().toLowerCase();
  const expected = allowed?.trim().toLowerCase();
  return Boolean(user.email_confirmed_at && email && expected && email === expected && expected.endsWith("@gainora.dk"));
}
