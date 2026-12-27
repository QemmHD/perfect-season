// Codex (OpenAI) · Astra. Player surface contract with native/players.rs.
// Six vec4s per primitive, 96 bytes, inline, no object handles. The orthogonal
// directions carry the radii. Coordinates are in packed atlas pixels.
//   [0] centre.xyz, material index
//   [4] forward.xyz, roundness (0 ellipsoid to 1 fitted sleeve)
//   [8] up.xyz, taper
//  [12] right.xyz, specular strength
//  [16] colour.rgb, sport (0 basketball, 1 soccer, 2 football)
//  [20] trim.rgb, number (100 for 00, -1 for plain)
export const STRIDE = 24;
export const SURFACE = {
  plain: 0,
  shirt: 1,
  shorts: 2,
  helmet: 3,
  boot: 4,
  sleeve: 5,
  eye: 6,
  band: 7,
  hair: 8,
  skin: 9,
  collar: 10,
  shoe: 11,
  pad: 12,
  palm: 13,
  face: 14,
  printed: 15,
  openHelmet: 16,
  crop: 17,
} as const;
