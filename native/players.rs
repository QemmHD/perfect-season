// Codex (OpenAI) · Astra. Orthographic model renderer. The input is a single
// position and material stream defined in court3d/mesh.ts. Render a rounded, tapered
// cylinder by intersecting an orthographic ray with the middle and two caps.
// The result is a smooth surface at any rotation, with real depth and light.
// No dependencies, heap pointers from the caller, file access or game state.
use std::cell::RefCell;

// Rust's f32::max/min lower to calls to fmaxf/fminf on this target.
// Keep comparisons in the inner loop in Wasm and cap channels after the
// saturating conversion. Inputs are finite float32 model coordinates.
#[inline(always)]
fn positive(x: f32) -> f32 {
    if x > 0. {
        x
    } else {
        0.
    }
}
#[inline(always)]
fn at_least(x: f32, limit: f32) -> f32 {
    if x > limit {
        x
    } else {
        limit
    }
}
#[inline(always)]
fn channel(x: f32) -> u32 {
    (x as u32).min(255)
}

// Only the output is a whole atlas. Reuse one strip of scratch for each
// 32-row block, matching the height granularity in court3d/native.ts.
const ROWS: usize = 32;
const WIDTH: usize = 1024;
const HEIGHT: usize = 768;
const PARTS: usize = 2450;
const STRIDE: usize = 24;
// A hit carries the precise original local point, including the cap normal.
// Lighting is deferred until every primitive has had its depth test.
#[derive(Copy, Clone, Default)]
struct Hit {
    local: V,
    normal_up: f32,
}
#[derive(Copy, Clone, Default)]
struct Surface {
    f: V,
    y: V,
    r: V,
    taper: f32,
    spec: f32,
    id: i32,
    kit: i32,
    no: i32,
    dye: V,
    trim: V,
}
struct Scene {
    parts: Vec<f32>,
    decals: Vec<u32>,
    colour: Vec<u32>,
    depth: Vec<f32>,
    hits: Vec<Hit>,
    surfaces: Vec<Surface>,
}
thread_local! {
    static MODEL: RefCell<Scene> = RefCell::new(Scene {
        parts: vec![0.;PARTS*STRIDE],
        decals: Vec::new(),
        colour: vec![0;WIDTH*HEIGHT],
        hits: vec![Hit::default();WIDTH*ROWS],
        surfaces: vec![Surface::default();PARTS],
        depth: vec![0.;WIDTH*ROWS],
    });
}

#[no_mangle]
pub extern "C" fn stream() -> usize {
    MODEL.with_borrow_mut(|scene| scene.parts.as_mut_ptr() as usize)
}

// The full detail viewer owns a separate module instance. Match atlases
// pay no texture allocation, front/back lookups or canvas readbacks.
const PANEL: usize = 256;
#[no_mangle]
pub extern "C" fn lettering() -> usize {
    MODEL.with_borrow_mut(|scene| {
        scene.decals.resize(2 * PANEL * PANEL, 0);
        scene.decals.as_mut_ptr() as usize
    })
}

#[no_mangle]
pub extern "C" fn paint(parts: usize, w: usize, h: usize) -> usize {
    if parts > PARTS || w > WIDTH || h > HEIGHT || w == 0 || h == 0 {
        return 0;
    }
    MODEL.with_borrow_mut(|scene| {
        let count = w * h;
        let colour = &mut scene.colour[..count];
        let surfaces = &mut scene.surfaces[..parts];
        // Zero means transparent. During the depth pass an opaque output slot
        // holds a one-based surface index. Resolve it in place exactly once.
        // Stale hit data is never read for an empty slot.
        for (strip, colour) in colour.chunks_mut(w * ROWS).enumerate() {
            let y0 = strip * ROWS;
            let max_y = (y0 + ROWS).min(h);
            let depth = &mut scene.depth[..colour.len()];
            colour.fill(0);
            depth.fill(f32::NEG_INFINITY);
            let hits = &mut scene.hits[..colour.len()];
            for (i, part) in scene.parts[..parts * STRIDE]
                .chunks_exact(STRIDE)
                .enumerate()
            {
                draw(
                    colour,
                    depth,
                    part,
                    w,
                    y0,
                    max_y,
                    hits,
                    &mut surfaces[i],
                    i as u32 + 1,
                );
            }
            for (pixel, hit) in colour.iter_mut().zip(hits.iter()) {
                if *pixel == 0 {
                    continue;
                }
                let Surface {
                    f,
                    y,
                    r,
                    taper,
                    spec,
                    id,
                    kit,
                    no,
                    dye,
                    trim,
                } = surfaces[*pixel as usize - 1];
                let Hit { local, normal_up } = *hit;
                let n = f
                    .mul(local.x)
                    .mad(r, local.z)
                    .mad(y, normal_up - taper * (1. + taper * local.y));
                let n = n.mul(1. / at_least(n.norm(), 0.0000001).sqrt());
                let rgb = if id == 15 && !scene.decals.is_empty() {
                    dress(&scene.decals, kit, dye, trim, local)
                } else {
                    base_of(id, kit, no, dye, trim, local)
                };
                *pixel = light(rgb, n, spec);
            }
        }
        colour.as_mut_ptr() as usize
    })
}

#[derive(Clone, Copy, Default)]
struct V {
    x: f32,
    y: f32,
    z: f32,
}
impl V {
    #[inline(always)]
    fn load(q: &[f32]) -> Self {
        Self {
            x: q[0],
            y: q[1],
            z: q[2],
        }
    }
    #[inline(always)]
    fn norm(self) -> f32 {
        self.x * self.x + self.y * self.y + self.z * self.z
    }
    #[inline(always)]
    fn mul(self, k: f32) -> Self {
        Self {
            x: self.x * k,
            y: self.y * k,
            z: self.z * k,
        }
    }
    #[inline(always)]
    fn mad(self, p: Self, k: f32) -> Self {
        Self {
            x: self.x + p.x * k,
            y: self.y + p.y * k,
            z: self.z + p.z * k,
        }
    }
    #[inline(always)]
    fn reciprocal(self) -> Self {
        self.mul(1. / at_least(self.norm(), 0.00001))
    }
}
const GLYPH: [u8; 70] = [
    14, 27, 27, 27, 27, 27, 14, 6, 14, 6, 6, 6, 6, 15, 30, 3, 3, 14, 24, 24, 31, 30, 3, 3, 14, 3,
    3, 30, 27, 27, 27, 31, 3, 3, 3, 31, 24, 24, 30, 3, 3, 30, 14, 24, 24, 30, 27, 27, 14, 31, 3, 3,
    6, 12, 12, 12, 14, 27, 27, 14, 27, 27, 14, 14, 27, 27, 15, 3, 3, 14,
];
#[inline(always)]
fn ink(num: i32, x: f32, y: f32) -> bool {
    if y < 0. || y >= 1. || x.abs() > 0.999 || num < 0 {
        return false;
    }
    let both = num > 9;
    let col = ((x + 1.) * if both { 6. } else { 3. }) as usize;
    let u = col % 6;
    if u == 5 {
        return false;
    }
    let digit = (if both && col < 6 {
        (num / 10) % 10
    } else {
        num % 10
    }) as usize;
    (GLYPH[digit * 7 + (y * 7.) as usize] & (1 << (4 - u))) != 0
}
#[inline(always)]
fn mix(a: V, b: V, k: f32) -> V {
    a.mul(1. - k).mad(b, k)
}

// Local coordinates travel with the skeleton. The two isolated faces never
// bleed backwards across the seams. Extra panels and piping stay outside the
// printable area. Use the upper body silhouette, even for an oblique view.
#[inline(never)]
fn dress(tex: &[u32], kit: i32, dye: V, trim: V, p: V) -> V {
    let h = p.y;
    let rear = p.x < 0.;
    let side = p.z / at_least(p.x * p.x + p.z * p.z, 0.000001).sqrt();
    let s = side.abs();
    let mut base = dye;
    let collar = if rear {
        0.79 + 0.55 * s * s
    } else if kit == 2 {
        0.58 + 0.64 * s
    } else {
        0.61 + 1.6 * s * s
    };
    if s > 0.925 {
        base = if s < 0.952 || s > 0.992 {
            mix(dye, trim, 0.87)
        } else {
            dye.mul(0.62)
        };
    } else if s > 0.893 {
        base = base.mul(0.7);
    }
    if kit == 1 && !rear && s > 0.8 && s < 0.827 {
        base = mix(dye, trim, 0.6);
    }
    if h > collar && s < 0.49 {
        if h > collar + 0.089 {
            return dye.mul(0.38);
        }
        return if h < collar + 0.052 {
            trim
        } else {
            dye.mul(0.88)
        };
    }
    let u = 0.5 + (if rear { side } else { -side }) * 0.6;
    let v = (0.71 - h) * 0.648;
    let mut print = false;
    if (0.0..1.0).contains(&u) && (0.0..1.0).contains(&v) {
        let x = (u * PANEL as f32) as usize;
        let y = (v * PANEL as f32) as usize;
        let i = (y + if rear { PANEL } else { 0 }) * PANEL + x;
        let pixel = tex[i];
        if pixel > 0 {
            let dye = V {
                x: (pixel & 255) as f32,
                y: ((pixel >> 8) & 255) as f32,
                z: ((pixel >> 16) & 255) as f32,
            }
            .mul(1. / 255.);
            base = mix(base, dye, (pixel >> 24) as f32 / 255.);
            print = true;
        }
    }
    // Interlock weave and angled folds at the bottom of the loose cloth.
    let weft = (h * 63. + side * 0.4).fract().abs();
    let warp = (side * 72.).fract().abs();
    if !print && weft > 0.72 && warp > 0.56 {
        base = base.mul(0.944);
    }
    if h < -0.25 {
        let t = (h * 4.09 + side * 0.6 + side * side * 1.65).fract().abs();
        base = base.mul(1. + (0.066 - 0.31 * (t - 0.5).abs()) * (-h - 0.25) * 1.5);
    }
    base.mul(1. - 0.53 * positive(h - 0.56) - 0.42 * positive(-h - 0.6))
}

#[inline(always)]
fn base_of(id: i32, kit: i32, no: i32, dye: V, trim: V, mut local: V) -> V {
    // Only materials with angular markings need a normalized cross section.
    let h = local.y;
    let pads = kit == 2;
    match id {
        1 | 2 | 3 | 8 | 14 | 16 | 17 => {}
        4 => return if h < -0.18 { trim } else { dye },
        5 | 12 => {
            return if (h < -0.38 && h > -0.6) || (pads && h < -0.13 && h > -0.23) {
                trim
            } else {
                dye
            }
        }
        _ => return dye,
    }
    let m = at_least(local.x * local.x + local.z * local.z, 0.000001).sqrt();
    local.x /= m;
    local.z /= m;
    let front = local.x;
    let side = local.z.abs();
    let mut base = dye;
    match id {
        1 => {
            if side > 0.90 {
                base = mix(base, trim, 0.67);
            }
            if side > 0.975 {
                base = dye.mul(0.65);
            }
            if h < -0.75 {
                base = base.mul(0.84);
            }
            let collar = if front > 0. {
                0.55 + 0.5 * side
            } else {
                0.79 + 0.25 * side
            };
            if h > collar && side < 0.52 {
                base = trim;
            }
            if h > collar + 0.12 && side < 0.47 {
                base = dye.mul(0.43);
            }
            let show = front < 0. || kit == 0 || pads;
            if front.abs() > 0.35 && show && no >= 0 {
                let rear = front < 0.;
                let x =
                    local.z * (if rear { 1. } else { -1. }) * (if no > 9 { 1.26 } else { 2.15 });
                let y = (if rear { 0.49 } else { 0.47 }) - h * (if pads { 0.91 } else { 1.03 });
                if ink(no, x, y) {
                    base = trim;
                }
                if rear && h > 0.56 && h < 0.69 && side < 0.6 {
                    base = mix(base, trim, 0.67);
                }
            }
            if !show && (h - 0.05).abs() < 0.108 && side < 0.66 {
                base = mix(base, trim, 0.74);
            }
            if h < -0.27 {
                let t = (h * 4.62 + local.z * 0.63).fract().abs();
                base = base.mul(1.05 - 0.198 * (t - 0.5).abs());
            }
            base = base.mul(1. - 0.34 * positive(h - 0.55));
        }
        2 => {
            if side > 0.94 || (h < -0.59 && h > -0.78) {
                base = trim;
            }
        }
        3 | 16 => {
            if side < 0.103 {
                base = trim;
            }
            if h < -0.46 {
                base = base.mul(0.68);
            }
            if front < -0.65 && h < -0.04 && h > -0.2 {
                base = mix(base, trim, 0.5);
            }
        }
        8 | 17 => {
            base = base.mul(1.01 - 0.25 * ((local.z * 3.66 + h * 0.255).fract().abs() - 0.5).abs());
        }
        14 => {
            if front > 0.45 && h > -0.15 && h < 0.16 && side < 0.79 {
                base = base.mul(0.85);
            }
            if h < -0.48 {
                base = base.mul(0.86);
            }
        }
        _ => {}
    }
    base
}
#[inline(always)]
fn light(rgb: V, n: V, spec: f32) -> u32 {
    let k = -0.455 * n.x - 0.772 * n.y + 0.445 * n.z;
    let lum = 0.69 + k * if k > 0. { 0.4 } else { 0.16 };
    let edge = (1. - n.z).clamp(0., 1.);
    let rim = positive(0.612 * n.x - 0.77 * n.y - 0.178 * n.z);
    let rim = rim * rim * rim * 0.32;
    let dot = positive(-0.268 * n.x - 0.454 * n.y + 0.849 * n.z);
    let p2 = dot * dot;
    let p4 = p2 * p2;
    let p8 = p4 * p4;
    let p16 = p8 * p8;
    let shine = if spec > 0.15 {
        p16 * p16 * p16
    } else {
        p16 * p2
    };
    let shine = shine * (0.038 + spec * 0.6);
    let rim_ao = edge * edge * edge * 0.36;
    let vis = (1. - rim_ao) * 255.;
    let r = channel(
        (rgb.x * (lum + 0.03 * positive(n.y)) + 0.96 * shine + 0.62 * rim) * vis + rim_ao * 7.,
    );
    let g = channel((rgb.y * lum + 0.98 * shine + 0.79 * rim) * vis + rim_ao * 10.);
    let b = channel((rgb.z * (lum + 0.06 * positive(-k)) + shine + rim) * vis + rim_ao * 20.);
    0xff000000 | (b << 16) | (g << 8) | r
}

#[inline(always)]
fn draw(
    out: &mut [u32],
    depth: &mut [f32],
    s: &[f32],
    w: usize,
    y0: usize,
    h: usize,
    hits: &mut [Hit],
    surface: &mut Surface,
    slot: u32,
) {
    let at = V::load(s);
    let f = V::load(&s[4..]);
    let y = V::load(&s[8..]);
    let r = V::load(&s[12..]);
    let taper = s[11].clamp(-0.5, 0.5);
    let spec = s[15];
    let band = s[7].clamp(0., 1.) * 0.83;
    let extent = 1. + taper.abs();
    // Reject an entire strip before computing the horizontal span and ray basis.
    let ry = (f.y * f.y + r.y * r.y).sqrt() * extent + y.y.abs();

    let top = ((at.y - ry + 0.5) as usize).max(y0);
    let bottom = ((at.y + ry + 0.5) as usize).min(h);
    if top >= bottom {
        return;
    }
    let rx = (f.x * f.x + r.x * r.x).sqrt() * extent + y.x.abs();
    let left = ((at.x - rx + 0.5) as usize).min(w);
    let right = ((at.x + rx + 0.5) as usize).min(w);
    if left >= right {
        return;
    }
    let f = f.reciprocal();
    let y = y.reciprocal();
    let r = r.reciprocal();
    let id = s[3] as i32;
    let kit = s[19] as i32;
    let no = s[23] as i32;
    let dye = V::load(&s[16..]);
    let trim = V::load(&s[20..]);
    let dx = V {
        x: f.x,
        y: y.x,
        z: r.x,
    };
    let dy = V {
        x: f.y,
        y: y.y,
        z: r.y,
    };
    let dz = V {
        x: f.z,
        y: y.z,
        z: r.z,
    };
    let end = 1. / ((1. - band) * (1. - band));
    let aa = dz.x * dz.x + dz.z * dz.z - (taper * dz.y) * (taper * dz.y);
    let cap_a = aa + dz.y * dz.y * end;
    let cap_inv = 1. / at_least(cap_a, 0.0000001);
    let band_inv = 1. / at_least(aa, 0.0000001);
    *surface = Surface {
        f,
        y,
        r,
        taper,
        spec,
        id,
        kit,
        no,
        dye,
        trim,
    };
    let initial = dx.mul(left as f32 + 0.5 - at.x);
    for row in top..bottom {
        let start = (row - y0) * w + left;
        let stop = (row - y0) * w + right;
        let mut from = initial.mad(dy, row as f32 + 0.5 - at.y);
        let line = &mut depth[start..stop];
        let pixels = &mut out[start..stop];
        for ((prior, pixel), hit) in line
            .iter_mut()
            .zip(pixels.iter_mut())
            .zip(hits[start..stop].iter_mut())
        {
            let p = from;
            from = from.mad(dx, 1.);
            // Radius at local height p.y is 1 + p.y * taper. The equation in
            // depth is A*t^2 + 2*B*t + C. Only the nearest valid hit can win.
            let radius = 1. + p.y * taper;
            let b = p.x * dz.x + p.z * dz.z - radius * taper * dz.y;
            let c = p.x * p.x + p.z * p.z - radius * radius;
            let delta = b * b - aa * c;
            let mut t;
            let off;
            if band > 0. && aa > 0.0000001 {
                if delta < 0. {
                    continue;
                }
                t = (delta.sqrt() - b) * band_inv;
                let level = p.y + t * dz.y;
                off = if level > band {
                    band
                } else if level < -band {
                    -band
                } else {
                    0.
                };
            } else {
                t = 0.;
                off = if dz.y >= 0. { band } else { -band };
            }
            let normal_up;
            if band == 0. || off != 0. {
                let hp = p.y - off;
                let bb = b + hp * end * dz.y;
                let cc = c + hp * hp * end;
                let det = bb * bb - cap_a * cc;
                if det < 0. {
                    continue;
                }
                t = (det.sqrt() - bb) * cap_inv;
                let level = p.y + t * dz.y;
                if (off > 0. && level < band - 0.0001) || (off < 0. && level > -band + 0.0001) {
                    continue;
                }
                normal_up = (level - off) * end;
            } else {
                normal_up = 0.;
            }
            let z = at.z + t;
            if z <= *prior {
                continue;
            }
            // Full-size football helmets have an actual opening from temple
            // to temple. A transparent face shield leaves the face behind it.
            if id == 16 {
                let shell = p.mad(dz, t);
                if shell.x > 0.46 && shell.y < -0.065 - shell.z * shell.z * 0.16 {
                    continue;
                }
            }
            if id == 17 {
                // The front hairline sits over the forehead. Bring it down
                // around the temples, leaving space in front of each ear.
                let cap = p.mad(dz, t);
                let rise = positive(cap.x + 0.03);
                let hairline = -0.262 + 0.384 * positive(cap.x + 0.91) + 0.117 * rise;
                if cap.y < hairline {
                    continue;
                }
            }
            // Preserve the first writer on an exact depth tie.
            *prior = z;
            *hit = Hit {
                local: p.mad(dz, t),
                normal_up,
            };
            *pixel = slot;
        }
    }
}
