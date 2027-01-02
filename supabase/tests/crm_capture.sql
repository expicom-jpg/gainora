-- Disposable database only. No real company, user, or partner data.
begin;
insert into public.partners(id,name,partner_type,status) values
 ('00000000-0000-4000-8000-000000000101','Synthetic Partner A','other','active'),
 ('00000000-0000-4000-8000-000000000102','Synthetic Partner B','other','active');
insert into public.partner_agents(id,partner_id,name,active) values
 ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','Synthetic A',true),
 ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000102','Synthetic B',true);
insert into private.crm_sellers(user_id,partner_agent_id,enabled) values
 ('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000201',true),
 ('00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000202',true);
insert into private.crm_assignment_managers(user_id,enabled) values ('00000000-0000-4000-8000-000000000303',true);
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; b uuid:='00000000-0000-4000-8000-000000000302'; manager uuid:='00000000-0000-4000-8000-000000000303'; result record; first_id uuid; n integer;
begin
 if (select count(*) from public.crm_capture_sellers(a))<>1 then raise exception 'Ordinary seller saw another seller'; end if;
 if (select count(*) from public.crm_capture_sellers(manager))<>2 then raise exception 'Manager could not see approved sellers'; end if;
 select * into result from public.crm_capture_verified_cvr(a,'99000001','Synthetic test','{}',now(),b);
 if result.outcome<>'not_authorized' then raise exception 'Ordinary seller assigned to another'; end if;
 select * into result from public.crm_capture_verified_cvr(a,'99000001','Synthetic test','{"advertisingProtection":"unknown"}',now());
 if result.outcome<>'saved' or result.lead_id is null then raise exception 'First capture failed'; end if;
 first_id:=result.lead_id;
 select * into result from public.crm_capture_verified_cvr(a,'99000001','Synthetic test','{}',now());
 if result.outcome<>'already_saved' or result.lead_id<>first_id then raise exception 'Same seller duplicate failed'; end if;
 select * into result from public.crm_capture_verified_cvr(b,'99000001','Synthetic test','{}',now());
 if result.outcome<>'unavailable' or result.lead_id is not null then raise exception 'Cross seller collision leaked ownership'; end if;
 select * into result from public.crm_capture_verified_cvr('00000000-0000-4000-8000-000000000399','99000002','Synthetic test','{}',now());
 if result.outcome<>'not_authorized' then raise exception 'Unmapped identity captured lead'; end if;
 select * into result from public.crm_capture_verified_cvr(a,'99000002','Synthetic test','{"contactEmail":"unwanted@example.invalid"}',now());
 if result.outcome<>'invalid' then raise exception 'Unapproved data accepted'; end if;
 for n in 2..20 loop
   select * into result from public.crm_capture_verified_cvr(a,(99000000+n)::text,'Synthetic test','{}',now());
   if result.outcome<>'saved' then raise exception 'Unexpected premature seller limit'; end if;
 end loop;
 select * into result from public.crm_capture_verified_cvr(a,'99000021','Synthetic test','{}',now());
 if result.outcome<>'limit_reached' then raise exception 'Seller exceeded 20 leads'; end if;
 select * into result from public.crm_capture_verified_cvr(b,'99000021','Synthetic test','{}',now());
 if result.outcome<>'saved' then raise exception 'Separate seller should have independent limit'; end if;
 select * into result from public.crm_capture_verified_cvr(manager,'99000022','Synthetic test','{}',now(),a);
 if result.outcome<>'limit_reached' then raise exception 'Manager bypassed assigned seller cap'; end if;
 select * into result from public.crm_capture_verified_cvr(manager,'99000022','Synthetic test','{}',now(),b);
 if result.outcome<>'saved' then raise exception 'Manager could not assign approved seller'; end if;
 select * into result from public.crm_register_pilot_candidate(a,'99000001','Synthetic test','{}',now(),b);
 if result.outcome<>'not_authorized' then raise exception 'Seller assigned another pilot'; end if;
 select * into result from public.crm_register_pilot_candidate(b,'99000001','Synthetic test','{}',now());
 if result.outcome<>'unavailable' then raise exception 'Seller captured another pilot'; end if;
 select * into result from public.crm_register_pilot_candidate(a,'99000001','Synthetic test','{}',now());
 if result.outcome<>'pilot_saved' or result.lead_id<>first_id then raise exception 'Existing lead was not marked pilot'; end if;
 select * into result from public.crm_register_pilot_candidate(a,'99000001','Synthetic test','{}',now());
 if result.outcome<>'already_pilot' then raise exception 'Pilot registered twice'; end if;
 select * into result from public.crm_register_pilot_candidate(manager,'99000022','Synthetic test','{}',now(),b);
 if result.outcome<>'pilot_saved' then raise exception 'Manager could not assign pilot'; end if;
 if (select count(*) from public.crm_list_pilot_candidates(a))<>1 or (select count(*) from public.crm_list_pilot_candidates(b))<>1 or (select count(*) from public.crm_list_pilot_candidates(manager))<>2 then raise exception 'Pilot scope failure'; end if;
 if (select count(*) from public.crm_list_leads(a))<>20 or (select count(*) from public.crm_list_leads(b))<>2 or (select count(*) from public.crm_list_leads(manager))<>22 then raise exception 'Lead list scope failed'; end if;
 if exists(select 1 from public.crm_list_leads(a) where cvr_number in ('99000021','99000022')) then raise exception 'Cross-seller lead read'; end if;
 if exists(select 1 from public.crm_list_pilot_candidates(a) where cvr_number<>'99000001') then raise exception 'Seller saw another pilot'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from private.crm_pilot_candidates)<>2 then raise exception 'Missing or duplicate pilot audit'; end if;
 if (select count(*) from private.crm_capture_events)<>22 then raise exception 'Missing or duplicate capture audit'; end if;
 if (select count(*) from public.leads where cvr_number is not null)<>22 then raise exception 'Unexpected CRM row count'; end if;
 if not exists(select 1 from private.crm_capture_events where actor_user_id='00000000-0000-4000-8000-000000000303' and assigned_seller_user_id='00000000-0000-4000-8000-000000000302') then raise exception 'Assignment audit missing actor and assignee'; end if;
 if exists(select 1 from public.leads where cvr_number is not null and (partner_id is null or partner_agent_id is null or cvr_source<>'Datafordeleren CVR')) then raise exception 'Attribution or provenance missing'; end if;
end $$;
set local role authenticated;
do $$
begin
 if has_function_privilege('public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid)','EXECUTE') or has_function_privilege('public.crm_list_pilot_candidates(uuid)','EXECUTE') then raise exception 'Authenticated pilot grant'; end if;
  begin
    perform * from public.crm_capture_verified_cvr('00000000-0000-4000-8000-000000000301','99000022','Synthetic test','{}',now());
    raise exception 'Authenticated account could invoke privileged CRM capture';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$
begin
  if has_function_privilege('public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid)','EXECUTE') or has_function_privilege('public.crm_list_pilot_candidates(uuid)','EXECUTE') then raise exception 'Anonymous pilot grant'; end if;
  if has_function_privilege('public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid)','EXECUTE') then raise exception 'Anonymous execution grant'; end if;
end $$;
rollback;

-- Sequential revocation regression; disposable CI only.
begin;
insert into public.partners(id,name,partner_type,status) values
 ('00000000-0000-4000-8000-000000000101','Synthetic A','other','active'),
 ('00000000-0000-4000-8000-000000000102','Synthetic B','other','active');
insert into public.partner_agents(id,partner_id,name,active) values
 ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','Synthetic A',true),
 ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000102','Synthetic B',true);
insert into private.crm_sellers(user_id,partner_agent_id,enabled) values
 ('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000201',true),
 ('00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000202',true);
insert into private.crm_assignment_managers(user_id,enabled) values ('00000000-0000-4000-8000-000000000303',true);
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; b uuid:='00000000-0000-4000-8000-000000000302'; m uuid:='00000000-0000-4000-8000-000000000303'; r record;
begin
 select * into r from public.crm_register_pilot_candidate(m,'99000101','Synthetic A','{}',now(),a);
 if r.outcome is distinct from 'pilot_saved' or r.lead_id is null then raise exception 'Fixture A failed'; end if;
 select * into r from public.crm_register_pilot_candidate(b,'99000102','Synthetic B','{}',now());
 if r.outcome is distinct from 'pilot_saved' or r.lead_id is null then raise exception 'Fixture B failed'; end if;
 if (select count(*) from public.crm_list_leads(m))<>2 or (select count(*) from public.crm_list_pilot_candidates(m))<>2 then raise exception 'Manager baseline failed'; end if;
end $$;
reset role;

-- Each revocation is tested independently, so one disabled control cannot mask another.
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; b uuid:='00000000-0000-4000-8000-000000000302'; m uuid:='00000000-0000-4000-8000-000000000303'; mode text; r record; actor uuid;
begin
 foreach mode in array array['seller','agent','partner'] loop
   if mode='seller' then update private.crm_sellers set enabled=false where user_id=a;
   elsif mode='agent' then update public.partner_agents set active=false where id='00000000-0000-4000-8000-000000000201';
   else update public.partners set status='paused' where id='00000000-0000-4000-8000-000000000101'; end if;
   set local role service_role;
   if exists(select 1 from public.crm_capture_sellers(a)) or exists(select 1 from public.crm_list_leads(a)) or exists(select 1 from public.crm_list_pilot_candidates(a)) then raise exception '%: revoked seller can read', mode; end if;
   if exists(select 1 from public.crm_capture_sellers(m) where seller_id=a) or exists(select 1 from public.crm_list_leads(m) where cvr_number='99000101') or exists(select 1 from public.crm_list_pilot_candidates(m) where cvr_number='99000101') then raise exception '%: manager sees revoked seller', mode; end if;
   foreach actor in array array[a,m] loop
     select * into r from public.crm_capture_verified_cvr(actor,'99000101','Synthetic A','{}',now(),a);
     if r.outcome is distinct from 'not_authorized' or r.lead_id is not null then raise exception '%: revoked duplicate leaked', mode; end if;
     select * into r from public.crm_capture_verified_cvr(actor,'99000103','Synthetic new','{}',now(),a);
     if r.outcome is distinct from 'not_authorized' or r.lead_id is not null then raise exception '%: revoked capture accepted', mode; end if;
     select * into r from public.crm_register_pilot_candidate(actor,'99000101','Synthetic A','{}',now(),a);
     if r.outcome is distinct from 'not_authorized' or r.lead_id is not null then raise exception '%: revoked pilot accepted', mode; end if;
   end loop;
   if (select count(*) from public.crm_capture_sellers(b))<>1 or (select count(*) from public.crm_list_leads(b))<>1 or (select count(*) from public.crm_list_pilot_candidates(b))<>1 then raise exception '%: other partner lost access', mode; end if;
   reset role;
   if mode='seller' then update private.crm_sellers set enabled=true where user_id=a;
   elsif mode='agent' then update public.partner_agents set active=true where id='00000000-0000-4000-8000-000000000201';
   else update public.partners set status='active' where id='00000000-0000-4000-8000-000000000101'; end if;
   set local role service_role;
   if (select count(*) from public.crm_list_leads(a))<>1 or (select count(*) from public.crm_list_pilot_candidates(a))<>1 then raise exception '%: authorized reactivation did not restore original', mode; end if;
   reset role;
   raise notice 'PASS sequential % revocation, denial, isolation and reactivation',mode;
 end loop;
end $$;

update private.crm_assignment_managers set enabled=false where user_id='00000000-0000-4000-8000-000000000303';
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; m uuid:='00000000-0000-4000-8000-000000000303'; r record;
begin
 if exists(select 1 from public.crm_capture_sellers(m)) or exists(select 1 from public.crm_list_leads(m)) or exists(select 1 from public.crm_list_pilot_candidates(m)) then raise exception 'Revoked manager can read'; end if;
 select * into r from public.crm_capture_verified_cvr(m,'99000103','Synthetic new','{}',now(),a);
 if r.outcome is distinct from 'not_authorized' or r.lead_id is not null then raise exception 'Revoked manager can assign'; end if;
 select * into r from public.crm_register_pilot_candidate(m,'99000101','Synthetic A','{}',now(),a);
 if r.outcome is distinct from 'not_authorized' or r.lead_id is not null then raise exception 'Revoked manager can register pilot'; end if;
 if (select count(*) from public.crm_list_leads(a))<>1 then raise exception 'Seller unexpectedly affected by manager revocation'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from public.leads where cvr_number in ('99000101','99000102'))<>2
 or exists(select 1 from public.leads where cvr_number='99000103')
 or (select count(*) from private.crm_capture_events)<>2
 or (select count(*) from private.crm_pilot_candidates)<>2 then raise exception 'Revocation attempts changed persisted data or audit'; end if;
end $$;

-- Every server-only CRM RPC must remain inaccessible to ordinary roles.
do $$
declare role_name text; signature text;
begin
 foreach role_name in array array['anon','authenticated'] loop
  foreach signature in array array[
   'public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid)',
   'public.crm_capture_sellers(uuid)',
   'public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid)',
   'public.crm_list_pilot_candidates(uuid)',
   'public.crm_list_leads(uuid)'
  ] loop
   if has_function_privilege(role_name,signature,'EXECUTE') then raise exception '% can execute %', role_name,signature; end if;
  end loop;
  if has_table_privilege(role_name,'public.leads','SELECT') or has_table_privilege(role_name,'public.leads','INSERT') or has_table_privilege(role_name,'public.leads','UPDATE') or has_table_privilege(role_name,'public.leads','DELETE') then raise exception '% has direct CRM lead grants',role_name; end if;
  if has_function_privilege(role_name,'public.crm_get_company_card(uuid,uuid)','EXECUTE')
   or has_function_privilege(role_name,'public.crm_save_company_card(uuid,uuid,integer,text,text,text,text,date)','EXECUTE')
   or has_table_privilege(role_name,'private.crm_company_cards','SELECT')
   or has_table_privilege(role_name,'private.crm_company_cards','UPDATE') then raise exception '% has company card grants',role_name; end if;
 end loop;
end $$;
rollback;

begin;
insert into public.partners(id,name,partner_type,status) values
 ('00000000-0000-4000-8000-000000000101','Synthetic A','other','active'),
 ('00000000-0000-4000-8000-000000000102','Synthetic B','other','active');
insert into public.partner_agents(id,partner_id,name,active) values
 ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','Synthetic A',true),
 ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000102','Synthetic B',true);
insert into private.crm_sellers(user_id,partner_agent_id,enabled) values
 ('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000201',true),
 ('00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000202',true);
insert into private.crm_assignment_managers(user_id,enabled) values ('00000000-0000-4000-8000-000000000303',true);
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; b uuid:='00000000-0000-4000-8000-000000000302'; m uuid:='00000000-0000-4000-8000-000000000303'; lid uuid;
begin
 select lead_id into lid from public.crm_register_pilot_candidate(a,'99000101','Synthetic A','{}',now());
 if lid is null then raise exception 'Card fixture failed'; end if;
 if (select revision from public.crm_get_company_card(a,lid)) is distinct from 0 then raise exception 'Missing initial revision'; end if;
 if public.crm_save_company_card(b,lid,0,'','','','cross',null) <> 'unavailable' then raise exception 'Cross-seller write accepted'; end if;
 if public.crm_save_company_card(a,lid,0,'Synthetic Contact','test@example.invalid','','Synthetic notes',null) <> 'saved' then raise exception 'Initial card save failed'; end if;
 if exists(select 1 from public.crm_get_company_card(b,lid)) then raise exception 'Cross-seller read accepted'; end if;
 if (select notes from public.crm_get_company_card(m,lid)) is distinct from 'Synthetic notes' then raise exception 'Manager scope failed'; end if;
 if public.crm_save_company_card(m,lid,0,'','','','stale',null) <> 'conflict' then raise exception 'Stale write accepted'; end if;
 if public.crm_save_company_card(m,lid,1,'','','','manager edit',null) <> 'saved' then raise exception 'Manager update failed'; end if;
 if (select notes from public.crm_get_company_card(a,lid)) is distinct from 'manager edit' then raise exception 'Shared update not visible'; end if;
 reset role;
 update private.crm_sellers set enabled=false where user_id=a;
 set local role service_role;
 if exists(select 1 from public.crm_get_company_card(a,lid)) or public.crm_save_company_card(a,lid,2,'','','','revoked',null)<>'unavailable' then raise exception 'Revoked seller card access'; end if;
 reset role;
 if (select count(*) from private.crm_company_card_events where lead_id=lid)<>2 then raise exception 'Incorrect card audit'; end if;
end $$;
reset role;
rollback;
