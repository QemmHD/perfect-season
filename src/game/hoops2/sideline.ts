// Codex (OpenAI) · extend the arena to both sidelines. The two banks of
// seats climb from the court apron, meeting the upright stands behind
// the rim. Their perspective follows the court, even through a corner pan.
// Shared by Rust and JS floor paths. Draw once per camera change.
import type { FieldTex } from '../pixel/persp';
import type { Cam3 } from './camera';

const AISLE = 30.2;       // distance from court centre, feet
const RAKE = 0.67;        // rise per foot of terrace
const HEIGHT = 0.825;     // compress the crowd a little up a sloping surface

export function sideStands(c: Cam3, tex: FieldTex, out: Uint32Array, q: number) {
  const { W, H, ch, f, pos, fwd, across } = c;
  const cols = Math.ceil(W / q), rows = Math.ceil(H / q);
  // The camera already supplies height and optical distance. Reuse
  // their ratio for exactly the same downward slope as the floor cast.
  const sn = ch / c.D, cs = Math.sqrt(Math.max(0, 1 - sn * sn));
  const { wall, wallK: k, wallY, wallH, wallW } = tex;
  const maxRow = Math.round(wallH * k) - 1;
  const dz = q * across.cz / f, dx = q * across.cx / f;
  if (Math.abs(dz) < 1e-7 || wallW <= 0 || maxRow <= 0) return;
  const base = (q - W) * 0.5 / f;
  const offset = wallW * 8;
  for (let row = 0; row < rows; row++) {
    const y = (c.hy - (row + 0.5) * q) / f;
    const front = cs + y * sn;
    const down = sn - y * cs;
    const x = front * fwd.cx + base * across.cx;
    const z = front * fwd.cz + base * across.cz;
    const first = row * cols;
    // A row of rays first crosses either the foot of a stand or the
    // diagonal join with the end stand. Outside that range skip the row.
    for (let sign = -1; sign <= 1; sign += 2) {
      const rise = sign * RAKE;
      const elevation = ch + (AISLE - pos.cz * sign) * RAKE;
      if (elevation <= 0) continue;
      const dir = sign * dz > 0 ? 1 : -1;
      const side = sign * z, step = sign * dz;
      const stop = (wallY - pos.cx) * RAKE;
      const edge = down > 0 ? ((AISLE - sign * pos.cz) * down / ch - side) / step :
        dir > 0 ? 0 : cols - 1;
      // lambda = elevation / (down + ray.cz * rise). Skip any
      // intersection beyond the back of the arena.
      const a = stop * side + (wallY - pos.cx) * down - elevation * x;
      const b = stop * step - elevation * dx;
      let lo = dir > 0 ? Math.max(0, Math.ceil(edge)) : 0;
      let hi = dir < 0 ? Math.min(cols - 1, Math.floor(edge)) : cols - 1;
      if (b > 0) lo = Math.max(lo, Math.ceil(-a / b));
      else if (b < 0) hi = Math.min(hi, Math.floor(-a / b));
      else if (a < 0) continue;
      if (lo > hi) continue;
      let den = down + rise * (z + lo * dz);
      let along = x + lo * dx;
      const delta = rise * dz;
      const centre = offset + (sign < 0 ? 11 + pos.cx : 98 - pos.cx) * k;
      const signK = -sign * k;
      for (let i = lo; i <= hi; i++, den += delta, along += dx) {
        const t = elevation / den;
        if (!(t > 0)) continue;
        const h = ch - t * down;
        let sy = (h / HEIGHT) * k;
        // On a very wide screen a second tier continues above the fascia.
        if (sy >= maxRow) sy = maxRow * 0.48 + (sy - maxRow) % (maxRow * 0.45);
        const u = Math.floor(centre + t * along * signK) % wallW;
        const v = maxRow - (sy > 0 ? sy | 0 : 0);
        out[first + i] = wall[v * wallW + (u < 0 ? u + wallW : u)];
      }
    }
  }
}
