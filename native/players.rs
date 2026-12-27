// Codex (OpenAI) · Astra. Orthographic model renderer. The input is a single
// position and material stream defined in court3d/mesh.ts. Render a rounded, tapered
// cylinder by intersecting an orthographic ray with the middle and two caps.
// The result is a smooth surface at any rotation, with real depth and light.
// No dependencies, heap pointers from the caller, file access or game state.
use std::cell::RefCell;

const WIDTH: usize = 1024;
const HEIGHT: usize = 768;
const PARTS: usize = 2450;
const STRIDE: usize = 24;
struct Scene {
    parts: Vec<f32>,
    colour: Vec<u32>,
    depth: Vec<f32>,
}
thread_local! {
    static MODEL: RefCell<Scene> = RefCell::new(Scene {
        parts: vec![0.;PARTS*STRIDE],
        colour: vec![0;WIDTH*HEIGHT],
        depth: vec![0.;WIDTH*HEIGHT],
    });
}

#[no_mangle]
pub extern "C" fn stream() -> usize {
    MODEL.with_borrow_mut(|scene| scene.parts.as_mut_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn paint(parts: usize, w: usize, h: usize) -> usize {
    if parts > PARTS || w > WIDTH || h > HEIGHT || w == 0 || h == 0 {
        return 0;
    }
    MODEL.with_borrow_mut(|scene| {
        let count = w * h;
        let colour = &mut scene.colour[..count];
        let depth = &mut scene.depth[..count];
        colour.fill(0);
        depth.fill(f32::NEG_INFINITY);
        for part in scene.parts[..parts * STRIDE].chunks_exact(STRIDE) {
            draw(colour, depth, part, w, h);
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
        self.mul(1. / self.norm().max(0.00001))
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

#[inline(always)]
fn base_of(id: i32, kit: i32, no: i32, dye: V, trim: V, mut local: V) -> V {
    if id == 0 || id == 9 || id == 7 || id == 6 || id == 13 || id == 11 {
        return dye;
    }
    let m = (local.x * local.x + local.z * local.z).max(0.000001).sqrt();
    local.x /= m;
    local.z /= m;
    let front = local.x;
    let h = local.y;
    let side = local.z.abs();
    let pads = kit == 2;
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
            base = base.mul(1. - 0.34 * (h - 0.55).max(0.));
        }
        2 => {
            if side > 0.94 || (h < -0.59 && h > -0.78) {
                base = trim;
            }
        }
        3 => {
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
        4 => {
            if h < -0.18 {
                base = trim;
            }
        }
        5 | 12 => {
            if (h < -0.38 && h > -0.6) || (pads && h < -0.13 && h > -0.23) {
                base = trim;
            }
        }
        8 => {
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
    let lum = 0.69 + 0.4 * k.max(0.) + 0.16 * k.min(0.);
    let edge = (1. - n.z).clamp(0., 1.);
    let rim = (0.612 * n.x - 0.77 * n.y - 0.178 * n.z).max(0.);
    let rim = rim * rim * rim * 0.32;
    let dot = (-0.268 * n.x - 0.454 * n.y + 0.849 * n.z).max(0.);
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
    let r = ((rgb.x * (lum + 0.03 * n.y.max(0.)) + 0.96 * shine + 0.62 * rim) * vis + rim_ao * 7.)
        .min(255.) as u32;
    let g = ((rgb.y * lum + 0.98 * shine + 0.79 * rim) * vis + rim_ao * 10.).min(255.) as u32;
    let b =
        ((rgb.z * (lum + 0.06 * (-k).max(0.)) + shine + rim) * vis + rim_ao * 20.).min(255.) as u32;
    0xff000000 | (b << 16) | (g << 8) | r
}

#[inline(always)]
fn draw(out: &mut [u32], depth: &mut [f32], s: &[f32], w: usize, h: usize) {
    let at = V::load(s);
    let f = V::load(&s[4..]);
    let y = V::load(&s[8..]);
    let r = V::load(&s[12..]);
    let taper = s[11].clamp(-0.5, 0.5);
    let spec = s[15];
    let band = s[7].clamp(0., 1.) * 0.83;
    let extent = 1. + taper.abs();
    let rx = (f.x * f.x + r.x * r.x).sqrt() * extent + y.x.abs();
    let ry = (f.y * f.y + r.y * r.y).sqrt() * extent + y.y.abs();
    let left = ((at.x - rx + 0.5) as usize).min(w);
    let top = ((at.y - ry + 0.5) as usize).min(h);
    let right = ((at.x + rx + 0.5) as usize).min(w);
    let bottom = ((at.y + ry + 0.5) as usize).min(h);
    if left >= right || top >= bottom {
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
    let cap_inv = 1. / cap_a.max(0.0000001);
    let band_inv = 1. / aa.max(0.0000001);
    let initial = dx.mul(left as f32 + 0.5 - at.x);
    for row in top..bottom {
        let start = row * w + left;
        let stop = row * w + right;
        let mut from = initial.mad(dy, row as f32 + 0.5 - at.y);
        let line = &mut depth[start..stop];
        let pixels = &mut out[start..stop];
        for (prior, pixel) in line.iter_mut().zip(pixels.iter_mut()) {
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
            let local = p.mad(dz, t);
            let n = f
                .mul(local.x)
                .mad(r, local.z)
                .mad(y, normal_up - taper * (1. + taper * local.y));
            let n = n.mul(1. / n.norm().max(0.0000001).sqrt());
            let rgb = base_of(id, kit, no, dye, trim, local);
            *prior = z;
            *pixel = light(rgb, n, spec);
        }
    }
}
