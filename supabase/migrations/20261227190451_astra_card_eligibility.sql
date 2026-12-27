-- Codex (OpenAI) · Astra. Keep every existing receipt, serial, counter and policy.
-- The only widened constraints cover aggregate circulation and signed copies.
-- Spotlight, GOAT, awards, wallet and save contracts do not change.
set local lock_timeout = '2s';

alter table public.ps_card_totals add constraint ps_card_totals_sport_astra check(sport in ('nba','nfl','soccer')) not valid;
alter table public.ps_card_copies add constraint ps_card_copies_sport_astra check(sport in ('nba','nfl','soccer')) not valid;
alter table public.ps_card_totals validate constraint ps_card_totals_sport_astra;
alter table public.ps_card_copies validate constraint ps_card_copies_sport_astra;
alter table public.ps_card_totals drop constraint ps_card_totals_sport_check;
alter table public.ps_card_copies drop constraint ps_card_copies_sport_check;
alter table public.ps_card_totals rename constraint ps_card_totals_sport_astra to ps_card_totals_sport_check;
alter table public.ps_card_copies rename constraint ps_card_copies_sport_astra to ps_card_copies_sport_check;

-- Keep the original actor lock and cumulative sequence. Foil IDs have a
-- leading holo~ and cannot wrap GOAT/Spotlight cards or regular seasons.
create or replace function public.ps_registry_copy(p_actor text,p_namespace text,p_sport text,p_uid text,p_card text,p_reason text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ps_card_copies%rowtype; t public.ps_card_totals%rowtype; minted boolean:=false;
begin
 if p_actor !~ '^[a-f0-9]{64}$' or p_namespace !~ '^[a-z0-9]{0,16}$' or p_sport not in ('nba','nfl','soccer') or length(p_uid) not between 1 and 200 or
    (p_card not like p_sport||':%' and p_card !~ ('^holo~'||p_sport||':(promo|legend|standout|landmark|live):')) or (p_reason is not null and p_reason not in ('sold','sbc')) then raise exception 'Invalid copy request'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor,0));
 select * into c from public.ps_card_copies where namespace=p_namespace and sport=p_sport and actor=p_actor and copy_uid=p_uid for update;
 if found then
  if c.card_id<>p_card then raise exception 'Copy edition mismatch'; end if;
 else
  -- GOAT/Spotlight can only originate in the server-authorized pack function.
  if p_card like p_sport||':goat:%' or p_card like p_sport||':spotlight:%' then raise exception 'Numbered chase receipt required'; end if;
  if (select count(*) from public.ps_card_copies where actor=p_actor and created_at>now()-interval '1 day')>=2000 then raise exception 'Registry copy limit reached. Try again later.'; end if;
  insert into public.ps_card_totals(namespace,sport,card_id,total,active_total,revision) values(p_namespace,p_sport,p_card,1,1,1)
  on conflict(namespace,sport,card_id) do update set total=public.ps_card_totals.total+1,active_total=public.ps_card_totals.active_total+1,revision=public.ps_card_totals.revision+1 returning * into t;
  insert into public.ps_card_copies(namespace,sport,actor,copy_uid,card_id,serial,request_id)
  values(p_namespace,p_sport,p_actor,p_uid,p_card,t.total,gen_random_uuid()) returning * into c;
  minted:=true;
 end if;
 if p_reason is not null and c.retired_at is null then
  update public.ps_card_copies set retired_at=now(),retired_reason=p_reason where namespace=p_namespace and sport=p_sport and actor=p_actor and copy_uid=p_uid returning * into c;
  update public.ps_card_totals set active_total=active_total-1,revision=revision+1 where namespace=p_namespace and sport=p_sport and card_id=p_card returning * into t;
 else
  select * into t from public.ps_card_totals where namespace=p_namespace and sport=p_sport and card_id=p_card;
 end if;
 return jsonb_build_object('uid',p_uid,'cardId',p_card,'retired',c.retired_at is not null,'mint',jsonb_build_object('serial',c.serial,'totalAtPull',greatest(c.serial,t.total),'activeAtPull',t.active_total,'requestId',c.request_id,'namespace',p_namespace),'active',t.active_total,'revision',t.revision,'created',minted);
end $$;
revoke all on function public.ps_registry_copy(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ps_registry_copy(text,text,text,text,text,text) to service_role;

-- One transaction per approved batch. Always take edition locks in the
-- same order. Preserve the order of pulls within each edition and restore
-- the caller's original positions in the reply.
create function public.ps_registry_batch(p_actor text,p_namespace text,p_sport text,p_copies jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 item record;
 response jsonb;
 results jsonb := '{}'::jsonb;
begin
 if p_copies is null or jsonb_typeof(p_copies) <> 'array' or jsonb_array_length(p_copies) not between 1 and 25 then
  raise exception 'Invalid copy batch';
 end if;
 for item in
  select a.copy, a.i from jsonb_array_elements(p_copies) with ordinality as a(copy,i)
  order by (a.copy->>'cardId') collate "C", a.i
 loop
  response := public.ps_registry_copy(p_actor,p_namespace,p_sport,item.copy->>'uid',item.copy->>'cardId',item.copy->>'reason');
  results := jsonb_set(results,array[item.i::text],response);
 end loop;
 return (select jsonb_agg(value order by key::integer) from jsonb_each(results));
end $$;
revoke all on function public.ps_registry_batch(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ps_registry_batch(text,text,text,jsonb) to service_role;
