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
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000301'; b uuid:='00000000-0000-4000-8000-000000000302'; result record; first_id uuid; n integer;
begin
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
end $$;
reset role;
do $$
begin
 if (select count(*) from private.crm_capture_events)<>21 then raise exception 'Missing or duplicate capture audit'; end if;
 if (select count(*) from public.leads where cvr_number is not null)<>21 then raise exception 'Unexpected CRM row count'; end if;
 if exists(select 1 from public.leads where cvr_number is not null and (partner_id is null or partner_agent_id is null or cvr_source<>'Datafordeleren CVR')) then raise exception 'Attribution or provenance missing'; end if;
end $$;
set local role authenticated;
do $$
begin
  begin
    perform * from public.crm_capture_verified_cvr('00000000-0000-4000-8000-000000000301','99000022','Synthetic test','{}',now());
    raise exception 'Authenticated account could invoke privileged CRM capture';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$
begin
  if has_function_privilege('public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz)','EXECUTE') then raise exception 'Anonymous execution grant'; end if;
end $$;
rollback;
