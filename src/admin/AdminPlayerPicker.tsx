// Codex (OpenAI). Resolve real published editions. GOATs still require the registry.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { getPool, seasonText, type Pool } from "../ut/pool";
import { UtCard } from "../ut/CardArt";
import { defaultFilter, filterBook } from "../ut/gallery";
import { currentWeek } from "../ut/packs";
import { landmarkCards } from "../ut/content-sbc";
import { standoutProgram } from "../ut/standouts";
import { TIER_NAMES } from "../ut/rate";
import { SPORT } from "../engine/sport";
import type { RatedCard, Tier } from "../ut/types";

export function useAwardPool(active: boolean) {
  const [pool, setPool] = useState<Pool | null>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    void getPool().then(
      (p) => { if (live) setPool(p); },
      () => { if (live) setPool(null); },
    );
    return () => { live = false; };
  }, [active]);
  return pool;
}

// Derived editions resolve via .get() but never appear in .values(). Use the
// same program and landmark catalogue as UT. No live or registered shortcuts.
export function awardEditions(pool: Pool, week: string): RatedCard[] {
  return [
    ...Array.from(pool.base.values()).filter(c =>
      /^(nba|nfl|soccer):(season|promo|legend|goat):/.test(c.line.id)),
    ...standoutProgram(pool, week).cards,
    ...landmarkCards(pool),
  ].sort((a, b) => b.ovr - a.ovr);
}

export function editionLabel(c: RatedCard): string {
  return [c.line.name, seasonText(c.line), c.line.abbr,
    c.line.week ? "Standout " + c.line.week : c.tier === "goat" ? "" : TIER_NAMES[c.tier]].filter(Boolean).join(" · ");
}

const PER_PAGE = 12;
export function AdminPlayerPicker({
  onSelect, pool, selected,
}: {
  onSelect: (card: RatedCard) => void;
  pool: Pool | null | undefined;
  selected?: string;
}) {
  const [query, setQuery] = useState(""),
    [tier, setTier] = useState<Tier | "all">("all"),
    [page, setPage] = useState(0);
  const results = useRef<HTMLDivElement>(null);
  const week = currentWeek();
  const book = useMemo(() => pool ? awardEditions(pool, week) : [], [pool, week]);
  const cards = useMemo(
    () => filterBook(book, new Map(), new Set(), { ...defaultFilter, query, tier }),
    [book, query, tier],
  );
  const perPage = tier === "standout" ? Math.max(cards.length, 1) : PER_PAGE;
  const pages = Math.ceil(cards.length / perPage);
  const index = Math.max(0, Math.min(page, pages - 1));
  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [index, query, tier]);
  return (
    <div className="admin-studio">
      <label>
        Find a player
        <input
          value={query}
          placeholder="Name, team or season"
          onChange={(e) => { setQuery(e.target.value); setPage(0); }}
        />
      </label>
      <label>
        Card edition
        <select
          aria-label="Reward card tier"
          value={tier}
          onChange={(e) => { setTier(e.target.value as Tier | "all"); setPage(0); }}
        >
          <option value="all">All editions</option>
          <option value="legend">Icons / Legends</option>
          {SPORT !== "soccer" && <option value="goat">GOAT</option>}
          <option value="standout">Weekly Standouts</option>
          {SPORT !== "soccer" && <option value="landmark">Landmark Seasons</option>}
          <option value="promo">Hot Season</option>
          <option value="gold">Gold</option>
          <option value="silver">Silver</option>
          <option value="bronze">Bronze</option>
        </select>
      </label>
      {pages > 1 && (
        <div className="adm-page-picker">
          <button disabled={!index} onClick={() => setPage(index - 1)}>PREVIOUS</button>
          <span className="num" aria-live="polite">{index + 1} / {pages}</span>
          <button disabled={index + 1 >= pages} onClick={() => setPage(index + 1)}>NEXT</button>
        </div>
      )}
      <div className="adm-player-results" ref={results}>
        {cards.slice(index * perPage, (index + 1) * perPage).map((c) => (
          <button key={c.line.id} aria-pressed={selected === c.line.id} onClick={() => onSelect(c)}>
            <UtCard rc={c} w={55} />
            <span>
              <b>{c.line.name}</b>
              <small>
                {seasonText(c.line)} · {c.line.abbr} · {c.line.pos.join(" / ")}
              </small>
              <small>
                {c.ovr} OVR ·{" "}
                {c.tier === "goat" ? "Registered GOAT award" : TIER_NAMES[c.tier]}
                {c.line.week && " · " + c.line.week}
              </small>
            </span>
          </button>
        ))}
      </div>
      {!cards.length && (
        <p>{pool ? "No matching editions." : pool === null ? "Couldn’t load your cards. Reopen Player cards to retry." : "Loading player editions…"}</p>
      )}
    </div>
  );
}
