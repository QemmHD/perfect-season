// Codex: season-only copies of AI runtime players. Online/draft and owned cards keep their ratings.
import type { Teams } from './teams';
import type { Pool } from './pool';
import type { LeagueTeam } from './league-state';
import { SOCCER_FORMATIONS } from './squad';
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
    // Arcade drafts a 4-3-3 by rating. Pin a multi-position rival to the
    // role it earned in this XI so it cannot displace a specialist, e.g.
    // a strong DM/CB at centre-back forcing a CB into midfield.
    const slots = team?.formation && SOCCER_FORMATIONS[team.formation];
    const roles = new Map(team?.players.map((p) => [
      p.cardId, slots?.find((slot) => slot.id === p.slot)?.pos
    ]));
    const them = pitch.them.map((p) => {
      const rc = editions.get(p.pid);
      if (!rc || rc.line.season !== p.season || rc.line.fr !== p.fr) return p;
      const live = withLeagueForm(rc, form[rc.line.id] ?? 0);
      const role = roles.get(rc.line.id);
      const pos = role && rc.line.pos.includes(role) ? [role] : p.pos;
      return { ...p, pos, ovr: live.ovr, attrs: { ...live.attrs } };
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
