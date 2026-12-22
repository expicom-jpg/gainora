# Gainora Workspace – internal calendar pilot

## Delivered on the development branch
- Individual Google OAuth authorization (code + PKCE, state, HTTPS callback).
- Verified matching Gainora login and Google Workspace identity; server-side allowlist.
- Read-only Google Calendar scope; own calendar and up to four explicitly configured shared calendars.
- Encrypted short-lived HttpOnly cookie bound to the verified user; no refresh token, no background polling or database copies.
- Private shared appointments rendered as busy; no descriptions, attendee emails, location or sensitive iCal URLs retrieved.
- Calendar display for the next seven days with a clearly labeled partial failure or limit.
- Explicit local disconnect and cookie cleanup on Gainora sign-out. Google account authorization remains revocable in the user's Google account.

## Release prerequisites (not performed by this change)
1. Keep `GOOGLE_WORKSPACE_ENABLED=false` until a dedicated internal Google Cloud OAuth web app and Calendar API are configured by Gainora's authorized administrator. Register the exact HTTPS callback `/api/workspace/google/callback` on the intended isolated environment; no wildcard origins.
2. Supply server-only Google OAuth client ID and secret, exact callback, a random 32-byte base64 cookie-encryption key, and a comma-separated allowlist of verified Gainora user email addresses through the environment's protected settings. Do not commit actual credentials or identities.
3. Configure `GOOGLE_WORKSPACE_CALENDARS` as a JSON object mapping the approved four labels (Salg, Ledelse, Kundemøder, Partneraktiviteter) to each shared calendar's ID. Use the normal calendar ID, never the secret iCal URL. For example: `{"Salg":"synthetic@group.calendar.google.com"}`.
4. With staging environment explicitly set, test with synthetic appointments and both separately authenticated accounts. Confirm account mismatch, expired/tampered state, revoked Google access, wrong-user cookie, missing configuration, shared private appointments, and no tenant crossover. No calendar containing real customer data before real-data release approval. In production the integration additionally requires REAL_CUSTOMER_DATA_READY=true.
5. Gmail draft creation is a separately disabled feature (GOOGLE_WORKSPACE_GMAIL_DRAFTS_ENABLED=false). Enable it only after the Gmail API is enabled, samples are synthetic, and each user separately consents to gmail.compose. Google’s scope includes sending; Gainora exposes only drafts.create, not send, list or read. No auto-retry after uncertainty; inspect Gmail Udkast before attempting again. Confirm the personal Gmail signature and recipient before manually sending. Drive API is separate future work.

The feature is not a replacement for Gainora login; neither user is automatically logged into the other user's Google account. Nothing is deployed to the production branch by this change.

## Gmail draft functionality
Four reusable draft templates are available without Google consent via explicit copy. When approved, the user may also create an unsent draft in their own verified Gmail account by explicit form submission. The account binding, origin protection, bounded request, MIME encoding and separate short-lived token are tested. No recipient is required for a draft. Gmail may reject an incomplete draft; the app handles failure without auto-retry. The app does not add a fixed signature to prevent duplication; the sender should confirm signature in Gmail.

## Dashboard access
The main overview, personal planner and synthetic sales workbench show a current-user Workspace panel. When the approved calendar session exists it previews five upcoming events, preserving partial failure and truncation indicators. No Google request is made when the user is not eligible or the calendar token is missing. The draft shortcut opens the editable template fields on the Workspace page. The sales CRM remains synthetic and no extra authorization scope is introduced.
