-- Disposable CI only. Simulate pre-existing rows and bindings; no customer data.
insert into public.partners(id,name,partner_type,status) values
 ('00000000-0000-4000-8000-000000000801','Previous synthetic partner','other','active');
insert into public.partner_agents(id,partner_id,name,active) values
 ('00000000-0000-4000-8000-000000000811','00000000-0000-4000-8000-000000000801','Previous synthetic agent',true);
insert into private.crm_sellers(user_id,partner_agent_id,enabled) values
 ('00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000811',true);
insert into private.crm_assignment_managers(user_id,enabled) values
 ('00000000-0000-4000-8000-000000000822',true);
insert into public.leads(id,company_name,partner_id,partner_agent_id,status,cvr_number,cvr_source,cvr_retrieved_at,cvr_snapshot,crm_seller_user_id)
values('00000000-0000-4000-8000-000000000831','Previous synthetic company','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000811','new','99000831','Datafordeleren CVR','2026-12-15 12:00Z','{}','00000000-0000-4000-8000-000000000821');
insert into private.crm_capture_events(id,lead_id,actor_user_id,assigned_seller_user_id,action) values
 ('00000000-0000-4000-8000-000000000841','00000000-0000-4000-8000-000000000831','00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000821','capture_verified_cvr');
insert into private.crm_pilot_candidates(lead_id,created_by,seller_user_id) values
 ('00000000-0000-4000-8000-000000000831','00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000821');
-- Save complete synthetic row baseline before migration in a CI-only schema.
create schema crm_upgrade_fixture;
create table crm_upgrade_fixture.baseline as
select 'partners' table_name,to_jsonb(x) row_json from public.partners x
union all select 'partner_agents',to_jsonb(x) from public.partner_agents x
union all select 'leads',to_jsonb(x) from public.leads x
union all select 'crm_sellers',to_jsonb(x) from private.crm_sellers x
union all select 'crm_managers',to_jsonb(x) from private.crm_assignment_managers x
union all select 'crm_capture_events',to_jsonb(x) from private.crm_capture_events x
union all select 'crm_pilot_candidates',to_jsonb(x) from private.crm_pilot_candidates x;
