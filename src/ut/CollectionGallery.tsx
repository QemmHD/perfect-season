// Codex (OpenAI) · Astra. Read the same rated copies as Club and Storage.
// Claim and inventory actions stay with UltimateTeam and the shared detail sheet.
import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import { Sheet } from '../ui/common';
import { UtCard } from './CardArt';
import { collectionRewards, type CollectionReward } from './collection';
import { registryNamespace, TEST_PAGE } from './registry';
import { useActiveCount } from './circulation';
import { packName } from './packs';
import { type Pool, seasonText } from './pool';
import { TIER_NAMES, TIER_ORDER } from './rate';
import { ScoutNote, UniformView } from './PlayerStudio';
import { bookCopies, bookEditions, defaultFilter, filterBook, selectCopy, type Filter, type Shelf } from './gallery';
import type { UtState } from './state';
import type { RatedCard } from './types';
import type { ClubCard } from './UltimateTeam';
import './gallery.css';

const shelves: [Shelf, string][] = [
  ['all', 'ALL'], ['owned', 'OWNED'], ['numbers', 'SERIALS'], ['missing', 'MISSING'], ['new', 'UNSEEN'],
];
const pageSize = 36;

interface Props {
  pool: Pool;
  day: string;
  ut: UtState;
  inventory: ClubCard[];
  onClaim: (id: string) => void;
  setsReady: number;
  onSets: () => void;
  onInspect: (uid: string) => void;
}

export function CollectionGallery({ pool, day, ut, inventory, onClaim, onSets, onInspect, setsReady }: Props) {
  const [filter, set] = useState<Filter>(defaultFilter);
  const [index, move] = useState(0);
  const [rewards, show] = useState(false);
  const [detail, inspect] = useState<{ base: RatedCard; uid?: string }>();
  const top = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const copies = useMemo(() => bookCopies(inventory), [inventory]);
  const seen = useMemo(() => new Set([...(ut.collected ?? []), ...copies.keys()]), [ut.collected, copies]);
  const catalog = useMemo(() => bookEditions(pool, day, seen), [pool, day, seen]);
  const tiers = useMemo(() => {
    const available = new Set(catalog.map(c => c.tier));
    return TIER_ORDER.filter(t => available.has(t)).reverse();
  }, [catalog]);
  const deferred = useDeferredValue(filter.query);
  const list = useMemo(() => filterBook(catalog, copies, seen, { ...filter, query: deferred }),
    [catalog, copies, seen, filter.tier, filter.shelf, filter.elite, filter.franchise, deferred]);
  const claims = ut.collectionClaims;
  const goals = useMemo(() => collectionRewards(pool, ut), [pool, ut.owned, ut.collected]);
  const ready = goals.filter(g => g.have >= g.need && !claims?.includes(g.id)).length;
  const discovered = goals[0]?.have ?? 0;
  const next = goals.find(g => g.id.startsWith('editions:') && discovered < g.need);
  const team = filter.franchise && goals.find(g => g.id === 'franchise:' + filter.franchise);
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  const page = Math.min(index, pages - 1);
  const change = (update: Partial<Filter>) => {
    move(0);
    set(previous => ({ ...previous, ...update }));
  };
  const find = (goal: CollectionReward) => {
    show(false);
    move(0);
    set({ ...defaultFilter, shelf: 'new', franchise: goal.id.startsWith('franchise:') ? goal.id.slice(10) : undefined });
    if (top.current) {
      top.current.scrollTop = 0;
      top.current.querySelectorAll('.ut-chips').forEach(row => { row.scrollLeft = 0; });
    }
  };
  const flip = (n: number) => {
    move(n);
    if (top.current && results.current)
      top.current.scrollTop += results.current.getBoundingClientRect().top - top.current.getBoundingClientRect().top - 8;
  };
  const clear = () => { set(defaultFilter); move(0); };
  return (
    <div className="page ut-gallery astra-book" ref={top}>
      <div className="ut-content-hero ut-book-hero">
        <div className="ut-book-progress">
          <span>EDITIONS DISCOVERED</span>
          <b className="disp num">{discovered.toLocaleString()}<small> / {catalog.length.toLocaleString()}</small></b>
          <i><em style={{ width: (next ? discovered * 100 / next.need : 100) + '%' }} /></i>
          <small>{next ? (next.need - discovered).toLocaleString() + ' to ' + next.need.toLocaleString() + ' editions' : 'All milestones reached'}</small>
        </div>
        <div className="book-actions">
          <button className="btn gold" aria-label={'COLLECTION REWARDS' + (ready ? ' · ' + ready + ' READY' : '')} onClick={() => show(true)}>
            REWARDS{!!ready && <b>{ready}</b>}
          </button>
          <button className="btn" aria-label="BROWSE SETS" onClick={onSets}>BROWSE SETS{!!setsReady && <b>{setsReady}</b>}</button>
        </div>
      </div>
      <label className="ut-gallery-search">
        <span className="eyebrow">Find a player, team or season</span>
        <input type="search" value={filter.query} autoComplete="off" spellCheck={false}
          placeholder="Name, team, position, year…" onChange={e => change({ query: e.target.value })} />
      </label>
      {team && (
        <button className="book-target" onClick={clear} aria-label="Clear franchise filter">
          <span><b>{team.title}</b> · {team.have} / {team.need}<small>Find a player you haven’t collected</small></span>
          <b aria-hidden="true">×</b>
        </button>
      )}
      <div className="ut-chips" aria-label="Gallery ownership">
        {shelves.map(([key, label]) => (
          <button key={key} className={'chip' + (filter.shelf === key ? ' on' : '')}
            aria-pressed={filter.shelf === key} onClick={() => change({ shelf: key })}>{label}</button>
        ))}
      </div>
      <div className="ut-chips" aria-label="Gallery tier">
        <button className={'chip book-elite' + (filter.elite ? ' on' : '')} aria-pressed={filter.elite}
          aria-label="90+ overall" onClick={() => change({ elite: !filter.elite })}>90+</button>
        <button className={'chip' + (filter.tier === 'all' ? ' on' : '')} aria-pressed={filter.tier === 'all'}
          onClick={() => change({tier:'all'})}>ALL TIERS</button>
        {tiers.map(t => (
          <button key={t} className={'chip ut-tf tf-' + t + (filter.tier === t ? ' on' : '')}
            aria-pressed={filter.tier === t} onClick={() => change({tier:t})}>{TIER_NAMES[t].toUpperCase()}</button>
        ))}
      </div>
      <div className="book-summary" ref={results}>
        <span className="eyebrow" aria-live="polite">{list.length.toLocaleString()} editions · {copies.size.toLocaleString()} owned</span>
        {filter !== defaultFilter && <button onClick={clear}>RESET</button>}
      </div>
      {list.length > 0 ? (
        <div className="ut-grid">
          {list.slice(page * pageSize, (page + 1) * pageSize).map(base => {
            const id = base.line.id, group = copies.get(id), card = selectCopy(group, filter);
            const rc = card?.rc ?? base, count = group?.length ?? 0;
            const status = count ? (count === 1 ? 'OWNED' : 'OWNED ×' + count) : seen.has(id) ? 'DISCOVERED' : 'MISSING';
            return (
              <button key={id} className={'ut-gridcard ut-book-card' + (count ? ' owned' : ' missing')}
                onClick={() => inspect({base,uid:card?.uid})}
                aria-label={[rc.line.name,rc.line.season,rc.ovr + ' ' + TIER_NAMES[rc.tier],status.toLowerCase(),
                  card?.oc.mint && 'issue ' + card.oc.mint.serial].filter(Boolean).join(', ')}>
                <UtCard rc={rc} w={80} level={card?.oc.level} mint={card?.oc.mint} />
                <small>{status}</small>
              </button>
            );
          })}
        </div>
      ) : <p className="empty">{filter.shelf === 'numbers' ? 'No matching serials. Eligible 90+ copies are numbered when you connect.' : 'No editions match these filters.'}</p>}
      {pages > 1 && (
        <div className="ut-gallery-pages">
          <button className="btn" disabled={!page} onClick={() => flip(page - 1)}>PREVIOUS</button>
          <span className="num">{page + 1} / {pages}</span>
          <button className="btn" disabled={page + 1 >= pages} onClick={() => flip(page + 1)}>NEXT</button>
        </div>
      )}
      <p className="note">Each season and special edition counts once. Sales and SBCs keep your discovery. Stored duplicates count as owned.</p>
      {rewards && <Rewards pool={pool} goals={goals} claims={claims} onClaim={onClaim} find={find} onClose={() => show(false)} />}
      {detail && (
        <Edition key={detail.base.line.id} base={detail.base} uid={detail.uid}
          group={copies.get(detail.base.line.id) ?? []} onClose={() => inspect(undefined)}
          onInspect={uid => { inspect(undefined); onInspect(uid); }} />
      )}
    </div>
  );
}

function Rewards({ pool, goals, claims, onClaim, find, onClose }: {
  pool: Pool;
  goals: CollectionReward[];
  claims?: string[];
  onClaim: (id: string) => void;
  find: (goal: CollectionReward) => void;
  onClose: () => void;
}) {
  const [q, search] = useState('');
  const status = (g: CollectionReward) => claims?.includes(g.id) ? 2 : g.have >= g.need ? 0 : 1;
  const sorted = goals.filter(g => g.title.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => {
      const statusDiff = status(a) - status(b);
      if (statusDiff || !a.id.startsWith('franchise:') || !b.id.startsWith('franchise:')) return statusDiff;
      return b.have / b.need - a.have / a.need || a.title.localeCompare(b.title);
    });
  return (
    <Sheet label="Collection rewards" kind="bottom" onClose={onClose}>
      {close => (
        <div className="ut-book-rewards book-prizes">
          <span className="eyebrow">COLLECTION REWARDS</span>
          <h2 className="disp">Milestones</h2>
          <p className="note">Collect five different players per team, or the full roster for smaller collections. Claiming a reward keeps every card.</p>
          <div className="ut-gallery-search">
            <input type="search" placeholder="Find a team or milestone…" aria-label="Find a team or milestone"
              value={q} onChange={e => search(e.target.value)} />
          </div>
          {!sorted.length && <p className="empty">No matching rewards.</p>}
          {sorted.map(g => {
            const done = status(g) === 2, can = status(g) === 0;
            return (
              <div key={g.id} className={'ut-book-goal' + (can ? ' ready' : '')}>
                <div>
                  <b>{g.title}</b>
                  <small>
                    {Math.min(g.have, g.need)} / {g.need} · {g.coins.toLocaleString()} coins
                    {g.pack ? ' + ' + packName(pool.sport, g.pack) : ''}
                  </small>
                  <i><em style={{ width: Math.min(100, (g.have / g.need) * 100) + '%' }} /></i>
                </div>
                <button className={'btn' + (can ? ' gold' : '')} disabled={done}
                  onClick={() => can ? onClaim(g.id) : close(() => find(g))}>
                  {done ? 'CLAIMED' : can ? 'CLAIM' : 'FIND'}
                </button>
              </div>
            );
          })}
          <button className="btn" onClick={() => close()}>CLOSE</button>
        </div>
      )}
    </Sheet>
  );
}

function Edition({ base, uid, group, onInspect, onClose }: {
  base: RatedCard;
  uid?: string;
  group: ClubCard[];
  onInspect: (uid: string) => void;
  onClose: () => void;
}) {
  const [selected, choose] = useState(uid);
  const [model, player] = useState(false);
  const card = group.find(c => c.uid === selected) ?? group[0];
  const rc = card?.rc ?? base, l = base.line, mint = card?.oc.mint;
  const tracked = !!mint || rc.ovr >= 90;
  const active = useActiveCount(l.sport, mint?.namespace ?? registryNamespace(), tracked ? l.id : undefined);
  const total = active.total ?? mint?.activeAtPull ?? mint?.totalAtPull;
  const where = !card ? undefined : card.storage ? 'DUPLICATE STORAGE' : card.slot ? 'STARTER · ' + card.slot : 'CLUB';
  return (
    <Sheet label={l.name + ' edition'} kind="bottom" onClose={onClose}>
      {close => (
        <div className="ut-catalog-detail book-edition">
          <span className={'ut-tiername t-' + rc.tier}>{TIER_NAMES[rc.tier].toUpperCase()} · {seasonText(l)} · {rc.pos}</span>
          <div className="astra-scout">
            <button onClick={() => player(false)} aria-pressed={!model}>CARD</button>
            <button onClick={() => player(true)} aria-pressed={model}>PLAYER</button>
          </div>
          {model ? <UniformView rc={rc} /> : <UtCard rc={rc} w={190} level={card?.oc.level} mint={mint} attrs tilt />}
          <div>
            <h2 className="disp">{l.name}</h2>
            <p className="note">{l.teamName}{where ? ' · ' + where : ''}</p>
          </div>
          {group.length > 1 && (
            <div className="book-copies" data-sheet-noswipe aria-label="Your copies">
              {group.map((c, index) => (
                <button key={c.uid} aria-pressed={c.uid === card?.uid} onClick={() => choose(c.uid)}>
                  <b>{c.oc.mint ? '#' + c.oc.mint.serial : 'COPY ' + (index + 1)}</b>
                  <small>{c.storage ? 'STORED' : 'CLUB'} · LV {c.oc.level}</small>
                </button>
              ))}
            </div>
          )}
          {tracked && !TEST_PAGE && (
            <div className="book-serial">
              {mint && <b className="num">{mint.serial}<i>/</i>{total}</b>}
              <span>
                <strong>{total === undefined ? 'Count unavailable' : total.toLocaleString() + (total === 1 ? ' active copy' : ' active copies')}</strong>
                <small>{mint ? 'Your issue stays fixed. Sales and SBCs lower the total.' :
                  card ? 'Your issue number will appear after sync.' : 'Worldwide circulation for this edition.'}
                  {total !== undefined && !active.fresh ? ' Last known count.' : ''}</small>
              </span>
            </div>
          )}
          {card ? (
            <button className="btn primary" onClick={() => close(() => onInspect(card.uid))}>MANAGE THIS COPY</button>
          ) : (
            <p className="note">{rc.tier === 'goat' ? 'Spotlight Packs have a 0.05% chance of a GOAT.' :
              rc.tier === 'spotlight' ? 'Find Spotlight editions in Spotlight Packs and event rewards.' :
              rc.tier === 'standout' ? 'Check Weekly Standouts in Challenges.' :
              rc.tier === 'landmark' ? 'Check the Landmark collection in Sets.' :
              rc.tier === 'program' ? 'Check this week’s program in the Store.' :
              'Find editions in packs and eligible squad-building rewards.'}</p>
          )}
          <ScoutNote rc={rc} short />
          <button className="btn" onClick={() => close()}>CLOSE</button>
        </div>
      )}
    </Sheet>
  );
}
