// Codex (OpenAI): HTTP contract checks use a mocked database; no live player or registry writes.
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { finalizeEvent } from 'nostr-tools/pure';
import { verifyAdminPack } from './admin-packs';
import catalog from './catalog.json';
vi.mock('./admin-packs.ts', async (actual) => ({...(await actual<object>()),verifyAdminPack:vi.fn()}));
let handler:(req:Request)=>Promise<Response>;
const endpoint='https://ryqaibujweiwwvdtswxj.supabase.co/functions/v1/card-registry';
const requestId='abcd1234-abcd-4123-a123-abcd12345678';
const fetchDb=vi.fn();
beforeAll(async()=>{
 vi.stubGlobal('Deno',{serve:(fn:typeof handler)=>{handler=fn;},env:{get:(key:string)=>key==='SUPABASE_URL'?'http://registry.test':'test-only'}});
 vi.stubGlobal('fetch',fetchDb);
 await import('./index');
});
beforeEach(()=>{fetchDb.mockReset();vi.mocked(verifyAdminPack).mockReset().mockResolvedValue(null);});
afterAll(()=>vi.unstubAllGlobals());
function post(payload:object){const event=finalizeEvent({kind:27235,created_at:Math.floor(Date.now()/1000),tags:[['u',endpoint],['method','POST']],content:JSON.stringify(payload)},new Uint8Array(32).fill(4));return new Request(endpoint,{method:'POST',body:JSON.stringify({event})});}
const base={v:1,namespace:'inspect',sport:'nba',kind:'spotlight',requestId};
describe('Codex registry HTTP compatibility',()=>{
 it('rejects unsigned requests and forged GOAT awards before accessing the database',async()=>{
  expect((await handler(new Request(endpoint,{method:'POST',body:JSON.stringify({event:{}})}))).status).toBe(401);
  const r=await handler(post({...base,kind:'admin-goat',voucher:{}}));expect(r.status).toBe(403);expect(fetchDb).not.toHaveBeenCalled();
 });
 it('preserves public counts and active circulation',async()=>{
  fetchDb.mockResolvedValue(new Response(JSON.stringify([{card_id:'nba:goat:test',total:32,active_total:30,revision:34}])));
  const r=await handler(new Request(endpoint+'?sport=nba&ns=inspect'));expect(r.status).toBe(200);expect(await r.json()).toEqual({counts:{'nba:goat:test':32},activeCounts:{'nba:goat:test':30},versions:{'nba:goat:test':34}});
 });
 it('preserves the original Spotlight RPC and turns signed GOAT awards into atomic numbered receipts',async()=>{
  for(const admin of [false,true]){
   vi.mocked(verifyAdminPack).mockResolvedValue(requestId);
   const cardId=catalog.nba.goat[0];
   fetchDb.mockImplementation(async(_url,options)=>{const p=JSON.parse(options.body);return new Response(JSON.stringify({id:p.p_request,kind:p.p_kind,tier:p.p_tier,cardId:p.p_card,sport:p.p_sport,namespace:p.p_namespace,serial:12,totalAtPull:12,seed:p.p_seed}));});
   const r=await handler(post({...base,...(admin?{kind:'admin-goat',voucher:{event:{content:JSON.stringify({goatCardId:cardId})},index:0}}:{})}));
   expect(r.status).toBe(200);const body=await r.json();expect(body.kind).toBe(admin?'admin-goat':'spotlight');
   const sent=JSON.parse(fetchDb.mock.lastCall![1].body);expect(sent.p_kind).toBe('spotlight');expect(sent.p_request).toBe(requestId);if(admin){expect(body.tier).toBe('goat');expect(body.cardId).toBe(cardId);expect(body.serial).toBe(12);}
  }
 });
 it('rejects a mismatched entitlement ID or unknown chosen GOAT without a database write',async()=>{
  vi.mocked(verifyAdminPack).mockResolvedValue('00000000-0000-4000-a000-000000000000');
  expect((await handler(post({...base,kind:'admin-goat',voucher:{}}))).status).toBe(403);
  vi.mocked(verifyAdminPack).mockResolvedValue(requestId);
  expect((await handler(post({...base,kind:'admin-goat',voucher:{event:{content:JSON.stringify({goatCardId:'nba:goat:no-such-edition'})},index:0}}))).status).toBe(400);expect(fetchDb).not.toHaveBeenCalled();
 });
});

describe('Astra registry · Codex (OpenAI)', () => {
 const soccer='soccer:promo:2013:22068:FCB', late='soccer:season:1962:151263:BOT';
 const copy=(cardId:string,level=1,reason?:string)=>({uid:'copy-'+cardId,cardId,level,reason});
 const send=(copies:unknown[],sport='soccer',v=2)=>handler(post({v,op:'copies',namespace:'inspect',sport,copies}));
 it('uses one ordered service call for signed copies and keeps the original IDs',async()=>{
  const raw=[copy(soccer),copy('holo~'+soccer),copy(late,3,'sbc')];
  fetchDb.mockResolvedValue(new Response(JSON.stringify(raw)));
  const r=await send(raw);
  expect(await r.json()).toEqual({copies:raw});
  expect(fetchDb).toHaveBeenCalledOnce();
  const [url,req]=fetchDb.mock.lastCall!;
  expect(url).toContain('/rpc/ps_registry_batch');
  const sent=JSON.parse(req.body);
  expect(sent.p_actor).toMatch(/^[a-f0-9]{64}$/);
  expect(sent).toEqual({p_actor:sent.p_actor,p_namespace:'inspect',p_sport:'soccer',
   p_copies:raw.map(({uid,cardId,reason})=>({uid,cardId,reason:reason??null}))});
 });
 it('rejects missing thresholds, crossover IDs, mislabelled foils, invalid levels and non-sale reasons',async()=>{
  for(const invalid of [copy(late,2),copy('nba:season:1988:jordami01:CHI'),copy('holo~'+late,5),
    copy('soccer:promo:2025:fake:FCB',5),copy('constructor',1),copy(soccer,6),copy(soccer,2,'gift')]) {
   const r=await send([copy(soccer),invalid]);
   expect(r.status).toBe(400);expect((await r.json()).retryIndividually).toBe(true);
  }
  for(const items of [[],Array(26).fill(copy(soccer))]) expect((await send(items)).status).toBe(400);
  expect((await send([copy(soccer)],'soccer',1)).status).toBe(400);
  expect(fetchDb).not.toHaveBeenCalled();
 });
 it('preserves weekly and rerun promo keys in the signed payload',async()=>{
  const weekly='nba:standout:2026-W44:1960:chambwi01:GSW';
  const repeat='holo~nba:live:s10-camp-battles-y12:1986:barklch01:PHI';
  fetchDb.mockResolvedValue(new Response('[]'));
  expect((await send([copy(weekly),copy(repeat)],'nba')).status).toBe(200);
  expect(JSON.parse(fetchDb.mock.lastCall![1].body).p_copies.map((c:{cardId:string})=>c.cardId)).toEqual([weekly,repeat]);
  expect((await send([copy(weekly.replace('W44','W55'))],'nba')).status).toBe(400);
 });
 it('honors old versions and allows legacy retirements without issuing those editions to new clubs',async()=>{
  const id='nba:season:1960:hagancl01:ATL';
  fetchDb.mockImplementation(async()=>new Response('{}'));
  expect((await send([copy(id,2)],'nba',1)).status).toBe(200);
  expect(fetchDb.mock.lastCall![0]).toContain('/rpc/ps_registry_copy');
  expect((await send([copy(id,2)],'nba')).status).toBe(400);
  expect((await send([copy(id,2,'sold')],'nba')).status).toBe(200);
  expect(fetchDb.mock.lastCall![0]).toContain('/rpc/ps_registry_batch');
  expect(fetchDb).toHaveBeenCalledTimes(2);
 });
 it('distinguishes a bad individual copy from a temporary outage or a daily limit',async()=>{
  for(const [message,status] of [['Copy edition mismatch',400],['offline',503],['Registry copy limit reached.',429]] as const){
   fetchDb.mockResolvedValueOnce(new Response(JSON.stringify({message}),{status:400}));
   const r=await send([copy(soccer)]);
   expect(r.status).toBe(status);expect(Boolean((await r.json()).retryIndividually)).toBe(status===400);
  }
 });
 it('reads only the requested soccer and foil editions', async()=>{
  const u=new URL(endpoint);u.searchParams.set('sport','soccer');
  u.searchParams.set('ids',JSON.stringify([soccer,'holo~'+soccer]));
  fetchDb.mockResolvedValue(new Response(JSON.stringify([{card_id:soccer,total:33,active_total:31,revision:35}])));
  const r=await handler(new Request(u));expect(r.status).toBe(200);
  expect(await r.json()).toEqual({counts:{[soccer]:33},activeCounts:{[soccer]:31},versions:{[soccer]:35}});
  expect(new URL(fetchDb.mock.lastCall![0]).searchParams.get('card_id')).toBe('in.("'+soccer+'","holo~'+soccer+'")');
  u.searchParams.set('ids',JSON.stringify(['nba:goat:test']));expect((await handler(new Request(u))).status).toBe(400);
 });
});

describe('Astra · signed legacy receipt recovery', () => {
 const old = { uid:'pack:old:7', cardId:'nba:season:1960:hagancl01:ATL', level:2 };
 const other = { ...old, uid:'pack:old:8' };
 const body = { v:2, op:'lookup', namespace:'inspect', sport:'nba', copies:[old] };
 const db = (rows:unknown[], range = rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0') =>
  new Response(JSON.stringify(rows), {headers:{'Content-Range':range}});
 const row = (actor:string, copy=old) => ({
  actor, namespace:'inspect', sport:'nba', copy_uid:copy.uid, card_id:copy.cardId,
  serial:12, request_id:requestId, retired_at:null, ps_card_totals:{total:32,active_total:8,revision:56},
 });
 it('looks up only the signed actor and restores request order, including explicit misses and retired issues', async () => {
  const third = { ...old, uid:'quoted:),uid.eq.test"\\' };
  const req = post({...body, copies:[old,other,third]});
  const actor = (await req.clone().json()).event.pubkey;
  fetchDb.mockResolvedValueOnce(db([{...row(actor,third),retired_at:'2026-10-01T00:00:00Z'}, row(actor)]));
  const r = await handler(req);
  expect(r.status).toBe(200);
  const live = {uid:old.uid, cardId:old.cardId, found:true, retired:false,
   mint:{serial:12,totalAtPull:32,activeAtPull:8,requestId,namespace:body.namespace},active:8,revision:56};
  expect(await r.json()).toEqual({actor, sport:'nba', namespace:'inspect', lookups:[
   live, {uid:other.uid,cardId:other.cardId,found:false}, {...live,uid:third.uid,retired:true},
  ]});
  expect(fetchDb).toHaveBeenCalledOnce();
  const [url, options] = fetchDb.mock.lastCall!;
  const u = new URL(url);
  expect(options.method).toBe('GET');
  expect(options.body).toBeUndefined();
  expect(options.headers.Prefer).toBe('count=exact');
  expect(u.pathname).toBe('/rest/v1/ps_card_copies');
  expect(u.searchParams.get('actor')).toBe('eq.'+actor);
  expect(u.searchParams.get('namespace')).toBe('eq.inspect');
  expect(u.searchParams.get('sport')).toBe('eq.nba');
  expect(u.searchParams.get('copy_uid')).toBe('in.('+[old,other,third].map(c=>JSON.stringify(c.uid)).join(',')+')');
 });
 it('accepts an exact empty NFL lookup in the public namespace without granting anything', async () => {
  const card = { uid:'pack:old:nfl', cardId:'nfl:season:1970:LAN353420:ARI', level:1 };
  fetchDb.mockResolvedValueOnce(db([]));
  const r = await handler(post({...body,sport:'nfl',namespace:'',copies:[card]}));
  expect(r.status).toBe(200);
  expect((await r.json()).lookups).toEqual([{uid:card.uid,cardId:card.cardId,found:false}]);
  const [url, req] = fetchDb.mock.lastCall!;
  expect(new URL(url).searchParams.get('namespace')).toBe('eq.');
  expect(req.method).toBe('GET');
 });
 it('rejects attempts to supply an actor, mutate an issue or read a different catalog', async () => {
  const unsigned = new Request(endpoint,{method:'POST',body:JSON.stringify({event:{content:JSON.stringify(body)}})});
  expect((await handler(unsigned)).status).toBe(401);
  for (const change of [{actor:'other'}, {v:1}, {namespace:'???'}, {sport:'soccer'}, {sport:'nfl'},
   {copies:[]}, {copies:[old,old]}, {copies:Array(26).fill(old)}, {copies:[{...old,reason:'sbc'}]},
   {copies:[{...old,level:1}]}, {copies:[{...old,level:6}]}, {copies:[{...old,uid:''}]},
   {copies:[{...old,uid:'a\0'}]}, {copies:[{...old,actor:'other'}]}, {copies:[{...old,cardId:catalog.nba.goat[0]}]},
   {copies:[{...old,cardId:catalog.nba.spotlight[0]}]}, {copies:[{...old,cardId:'nba:season:missing'}]}]) {
   expect((await handler(post({...body,...change}))).status).toBe(400);
  }
  expect(fetchDb).not.toHaveBeenCalled();
 });
 it('a truncated database read or unrelated row cannot be an absence or a receipt', async () => {
  const actor = (await post(body).json()).event.pubkey;
  for (const response of [new Response('[]'), db([], '*/1'), db([row(actor)], '0-0/2'), db([row(actor),row(actor)]),
    db([row('different')]), db([row(actor,other)]), db([{...row(actor),namespace:'other'}]),
    db([{...row(actor),sport:'nfl'}]), db([{...row(actor),ps_card_totals:null}]), db([{...row(actor),retired_at:undefined}])]) {
   fetchDb.mockResolvedValueOnce(response);
   const r = await handler(post(body));
   expect(r.status).toBe(503);
   expect(await r.json()).not.toHaveProperty('lookups');
  }
  fetchDb.mockResolvedValueOnce(db([{...row(actor),card_id:'nba:season:1987:cartwbi01:NYK'}]));
  const r = await handler(post(body));
  expect(r.status).toBe(400);
  expect((await r.json()).retryIndividually).toBe(true);
  expect(fetchDb.mock.calls.every(([,req])=>req.method==='GET')).toBe(true);
 });
});
