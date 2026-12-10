# Workspace integration preparation (design only)

Status: proposed; no runtime integration or production data access enabled. Keep this work separate from dashboard P0 and security gates. Existing Supabase Auth, RLS and audit controls remain authoritative.

## Implementation boundaries
- Dedicated internal Workspace OAuth client; exact HTTPS redirect URIs per environment. Use server-side authorization code flow, state, PKCE where applicable, short-lived sessions and explicit account binding. Do not grant domain-wide delegation by default.
- Request incremental scopes only when features are enabled: Gmail send for approved outbound emails; request additional mail access only after review; calendar events for authorized calendars; drive.file for app-created/selected documents. Avoid broad mailbox or Drive read access.
- Store OAuth client secrets in deployment secret storage, encrypted refresh tokens server-side with restricted access and revocation, never expose tokens to browser clients or logs. Separate staging and production credentials.
- Verify identity and application role on every request; Workspace membership alone does not grant platform admin rights.
- Bind each authorized connection to organization, user, scopes and provider account. Enforce tenant-scoped RLS; server routes must independently validate membership and resource ownership. No cross-tenant search or sync.
- Log actor, tenant, action, outcome, time and safe resource references; never message bodies, credentials or financial data in audit logs.

## Dashboard contracts
| Feature | Platform administrator | Sales/partner workspace |
|---|---|---|
| Connection status | Authorized configuration, scope and revocation status; audit | Own connection status and reauthorization |
| Gmail | Approved operational communications | Draft and send CRM follow-up with explicit human approval |
| Calendar | Authorized leadership and operational calendars | Sales, customer and partner events within granted access |
| Drive | Approved business documentation and access oversight | Selected sales and partner documents; no blanket Drive access |
| CRM | Role-gated oversight | Tenant-scoped activity timeline and follow-up |

## Acceptance tests (synthetic data)
- OAuth rejects altered state, unauthorized redirects, wrong account binding, revoked grants and expired sessions.
- Sales cannot access administrative routes or unrelated tenant resources; test API as well as UI.
- Emails require approval and recipient validation; retries are idempotent. Calendar events handle timezone and duplicate requests. Drive operations restrict selected files; no public link sharing by default.
- Secrets absent in git, browser bundle and logs; audit records verified. Disconnect revokes local access and provider grant where supported.
- Test delivery, calendar creation/update, Drive upload/read and CRM activity recording end-to-end with synthetic data only.

## Release gate
Workspace tenant and domain verification, two-factor enrollment, approved OAuth consent and scopes, vendor privacy/DPA and data lifecycle review, P0 CI/RLS/audit checks, and explicit production readiness approval are prerequisites. Do not set REAL_CUSTOMER_DATA_READY=true as part of this work.
