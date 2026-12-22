// Preview-only demonstration visibility. Does not grant platform admin privilege.
export function canViewFounderDemo(user: {id?: string | null; email_confirmed_at?: string | null}, allowed = process.env.GAINORA_FOUNDER_DEMO_USER_ID): boolean {
  const expected = allowed?.trim();
  return Boolean(user.email_confirmed_at && user.id && expected && user.id === expected);
}
