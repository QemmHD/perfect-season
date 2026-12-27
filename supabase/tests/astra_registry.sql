-- Codex (OpenAI) · test after all migrations in an isolated PostgreSQL database.
-- The whole exercise is rolled back. Never add test users to the live ledger.
begin;
set local role service_role;
do $$
declare
 n text := 'astra' || substr(replace(gen_random_uuid()::text,'-',''),1,10);
 a text := repeat('b',64);
 b text := repeat('d',64);
 x text := 'soccer:promo:2013:22068:FCB';
 y text := 'holo~' || x;
 cells jsonb; r jsonb; e jsonb;
begin
 if has_function_privilege('authenticated','public.ps_registry_batch(text,text,text,jsonb)','execute') or
    has_function_privilege('anon','public.ps_registry_batch(text,text,text,jsonb)','execute') then
  raise exception 'only the registry server may mint';
 end if;
 cells := jsonb_build_array(
  jsonb_build_object('uid','first','cardId',x),
  jsonb_build_object('uid','foil','cardId',y),
  jsonb_build_object('uid','second','cardId',x));
 r := public.ps_registry_batch(a,n,'soccer',cells);
 if (r#>>'{0,mint,serial}',r#>>'{1,uid}',r#>>'{1,mint,serial}',r#>>'{2,mint,serial}')
     is distinct from ('1'::text,'foil'::text,'1'::text,'2'::text) then raise exception 'wrong order or overlapping editions %', r; end if;
 e := public.ps_registry_batch(a,n,'soccer',cells);
 if e#>>'{0,mint,requestId}' is distinct from r#>>'{0,mint,requestId}' or e#>>'{2,active}' is distinct from '2' then raise exception 'retry issued twice'; end if;
 r := public.ps_registry_copy(b,n,'soccer','first',x);
 if r#>>'{mint,serial}' is distinct from '3' or r->>'active' is distinct from '3' then raise exception 'another player did not share the sequence'; end if;
 perform public.ps_registry_copy(a,n,'soccer','first',x,'sold');
 perform public.ps_registry_copy(a,n,'soccer','first',x,'sold');
 perform public.ps_registry_copy(a,n,'soccer','second',x,'sbc');
 r := public.ps_registry_copy(b,n,'soccer','first',x);
 if r#>>'{mint,serial}' is distinct from '3' or r->>'active' is distinct from '1' then raise exception 'expected 3/1 after a sale and SBC'; end if;
 r := public.ps_registry_copy(a,n,'soccer','offline',x,'sold');
 if r#>>'{mint,serial}' is distinct from '4' or r->>'active' is distinct from '1' or r->>'retired' is distinct from 'true' then raise exception 'offline sale failed'; end if;
 r := public.ps_registry_copy(b,n,'soccer','new',x);
 if r#>>'{mint,serial}' is distinct from '5' or r->>'active' is distinct from '2' then raise exception 'reused serial'; end if;
 begin
  perform public.ps_registry_batch(a,n,'soccer',jsonb_build_array(
   jsonb_build_object('uid','rollback','cardId',y),jsonb_build_object('uid','foil','cardId',x)));
  raise exception 'accepted a different edition';
 exception when raise_exception then
  if sqlerrm <> 'Copy edition mismatch' then raise; end if;
 end;
 r := public.ps_registry_copy(a,n,'soccer','foil',y);
 if r->>'active' is distinct from '1' then raise exception 'partial updates survived a failed batch'; end if;
 begin
  perform public.ps_registry_copy(a,n,'nba','forged','nba:goat:test');
  raise exception 'accepted an unconfirmed chase';
 exception when raise_exception then
  if sqlerrm <> 'Numbered chase receipt required' then raise; end if;
 end;
end $$;
rollback;
