// Codex: season-only copies of AI runtime players. Online/draft and owned cards keep their ratings.
import type { Teams } from './teams';
import type { Pool } from './pool';
import type { LeagueTeam } from './league-state';
import { rateCard, toHooper } from './rate';
import { matchGrade } from './scouting';
import { withLeagueForm } from './league-form';
import type { FbPlayer } from '../game/football2/types';
export function applyLeagueTeams(
  teams: Teams,
  pool: Pool,
  form: Record<string, number>,
  team?: LeagueTeam
): Teams {
  if (pool.sport === 'soccer') {
    const pitch = teams.soccerCards;
    if (!pitch) return teams;
    // CardForPitch keeps the player and season but drops the edition id.
    // The saved XI has one card per player. Recover that exact edition
    // from the eleven form entries, never a lookup across all seasons.
    const editions = new Map(Object.keys(form).flatMap((id) => {
      const rc = pool.base.get(id);
      return rc ? [[rc.line.pid, rc] as const] : [];
    }));
    // A saved season opponent has an exact slot for each card. Preserve
    // every eligible role on the card, even when its active slot is secondary.
    const slots = new Map(team?.players.map((p) => [p.cardId, p.slot]));
    const them = pitch.them.map((p) => {
      const rc = editions.get(p.pid);
      if (!rc || rc.line.season !== p.season || rc.line.fr !== p.fr) return p;
      const live = withLeagueForm(rc, form[rc.line.id] ?? 0);
      const slot = slots.get(rc.line.id);
      const selection = team?.formation && slot ? { slot, formation: team.formation } : {};
      return { ...p, ...selection, ovr: live.ovr, attrs: { ...live.attrs } };
    });
    return { ...teams, soccerCards: { us: pitch.us, them } };
  }
  const fb = (p: FbPlayer): FbPlayer => {
    const line = pool.byId.get(p.id);
    if (!line) return p;
    const rc = withLeagueForm(rateCard(line, 1, p.pos), form[p.id] ?? 0);
    return { ...p, ovr: matchGrade(rc), a: { ...rc.attrs } };
  };
  if (pool.sport === 'nba')
    return {
      ...teams,
      rivalFive: teams.rivalFive?.map((p) =>
        toHooper(
          withLeagueForm(
            rateCard(pool.byId.get(p.id)!, 1, p.pos),
            form[p.id] ?? 0
          )
        )
      ),
      rivalBench: teams.rivalBench?.map((p) =>
        toHooper(
          withLeagueForm(
            rateCard(pool.byId.get(p.id)!, 1, p.pos),
            form[p.id] ?? 0
          )
        )
      )
    };
  const o = teams.rivalOffense!,
    d = teams.rivalDefense!;
  return {
    ...teams,
    rivalOffense: {
      ...o,
      qb: fb(o.qb),
      rb: fb(o.rb),
      wr: o.wr.map(fb) as typeof o.wr,
      te: fb(o.te),
      ol: o.ol.map(fb) as typeof o.ol,
      k: fb(o.k)
    },
    rivalDefense: {
      ...d,
      dl: d.dl.map(fb) as typeof d.dl,
      lb: d.lb.map(fb) as typeof d.lb,
      cb: d.cb.map(fb) as typeof d.cb,
      s: d.s.map(fb) as typeof d.s
    }
  };
}
