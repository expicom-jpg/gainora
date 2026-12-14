# CVR → CRM capture (staged, not released)

- Existing leads table is extended, not replaced.
- Only a verified server may call the RPC. A seller map links a verified immutable Auth user to exactly one active partner agent; no client-supplied owner or partner attribution. Do not expose service credentials or allow users to submit arbitrary CVR snapshots.
- Atomic capture, one CVR globally, maximum 20 active/captured leads per seller, same-seller repeat idempotent, cross-seller collision gives no ownership details. Audit event is written in the same transaction. Won/lost do not count toward the active cap, but still reserve the CVR; assignment release/reassignment policy and audit are intentionally not implemented until approved.
- Store only public company fields from the server-fetched allowlist, provenance and timestamp. No contacts, owners, financials, emails or automatic outreach in this stage.
- CI applies the staged SQL exclusively in disposable PostgreSQL. Tests cover service role only, unmapped identity, collision, duplicates, cap, audit and attribution. No hosted migrations or seller bindings are made by CI.
- Before release: dedicated staging database; migration review and local advisors; real Shaddie/Morten auth identities, partner/agent bindings, server route with CSRF/origin checks and verified identity, no direct lead writes/reads; tests for partner isolation on reads, concurrency, deactivation, retention, safe release and ownership change. Do not copy real data into staging. Keep production/customer-data gates closed.
