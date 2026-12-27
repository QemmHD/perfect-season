// Copyright 2026 Codex (OpenAI), for Perfect Season.
// Same world units and arithmetic order as src/game/hoops2/floor.ts.
// This is a renderer only. It has no clock, entropy, network or game state.
use std::cell::RefCell;
thread_local! {
    // Allocate per texture, including scratch space for the frame. No escaped
    // Rust references or raw pointer access. The JS side retains offsets only.
    static MAP: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(words: usize) -> usize {
    if words == 0 || words > 4 * 1024 * 1024 {
        return 0;
    }
    MAP.with_borrow_mut(|data| {
        data.resize(words, 0);
        data.as_mut_ptr() as usize
    })
}

#[inline(always)]
fn pixel(px: &[u32], w: usize, h: usize, u: f64, v: f64, dark: u32) -> u32 {
    // The outer branches prove range before conversion. WebAssembly traps
    // on invalid non-saturating conversions so never convert NaN or infinity.
    if u >= 0.0 && u < w as f64 && v >= 0.0 && v < h as f64 {
        let ix = v as usize * w + u as usize;
        px[ix]
    } else {
        dark
    }
}

#[no_mangle]
pub extern "C" fn floor(
    width: usize,
    height: usize,
    q: usize,
    f: f64,
    ch: f64,
    hy: f64,
    cs: f64,
    sn: f64,
    cx: f64,
    cz: f64,
    fx: f64,
    fz: f64,
    ax: f64,
    az: f64,
    x0: f64,
    y0: f64,
    k: f64,
    w: usize,
    h: usize,
    ww: usize,
    wall: f64,
    wh: f64,
    wk: f64,
    dark: u32,
) -> usize {
    if q == 0
        || width == 0
        || height == 0
        || width > 8192
        || height > 8192
        || w < 4
        || h < 4
        || w > 8192
        || h > 8192
        || ww == 0
        || ww > 8192
    {
        return 0;
    }
    let cols = width.div_ceil(q);
    let rows = height.div_ceil(q);
    let q = q as f64;
    let x = (q * 0.5 - width as f64 * 0.5) / f;
    let dx = q / f;
    let wr = (wh * wk).round() as usize;
    if wr == 0 || wr > 8192 {
        return 0;
    }
    let n1 = w * h;
    let n2 = (w >> 1) * (h >> 1);
    let n3 = (w >> 2) * (h >> 2);
    let size = n1 + n2 + n3 + ww * wr + 256;
    MAP.with_borrow_mut(|data| {
        if data.len() < size + rows * cols {
            return 0;
        }
        let (src, out) = data.split_at_mut(size);
        let (l0, src) = src.split_at(n1);
        let (l1, src) = src.split_at(n2);
        let (l2, src) = src.split_at(n3);
        let (fans, sky) = src.split_at(ww * wr);
        for (oy, row) in out[..rows * cols].chunks_exact_mut(cols).enumerate() {
            let sy = oy as f64 * q + q * 0.5;
            let v = (hy - sy) / f;
            let fw = cs + v * sn;
            let dn = sn - v * cs;
            let t = if dn > 1e-4 { ch / dn } else { f64::INFINITY };
            let ground = |xp: f64| cx + t * (fw * fx + xp * ax);
            if t < 1e6 && ground(x) <= wall && ground(x + dx * (cols - 1) as f64) <= wall {
                let want = t * q / f * k;
                let (pixels, w, h, k) = if want < 1.6 {
                    (l0, w, h, k)
                } else if want < 3.2 {
                    (l1, w >> 1, h >> 1, k * 0.5)
                } else {
                    (l2, w >> 2, h >> 2, k * 0.25)
                };
                let mut u = (cz + t * fw * fz + t * x * az - x0) * k;
                let mut v = (y0 - (cx + t * fw * fx + t * x * ax)) * k;
                let du = t * dx * az * k;
                let dv = -t * dx * ax * k;
                // An affine scanline whose endpoints lie inside the same mip
                // cannot leave that mip. Keep a small margin for accumulated
                // rounding and use the checked path anywhere near the edges.
                let len = (cols - 1) as f64;
                let inset = |x: f64, span: usize| x > 0.001 && x < span as f64 - 0.001;
                if inset(u, w) && inset(v, h) && inset(u + du * len, w) && inset(v + dv * len, h) {
                    for dst in row {
                        *dst = pixels[v as usize * w + u as usize];
                        u += du;
                        v += dv;
                    }
                } else {
                    for dst in row {
                        *dst = pixel(pixels, w, h, u, v, dark);
                        u += du;
                        v += dv;
                    }
                }
                continue;
            }
            let sky_ink =
                sky[((sy / (height as f64 * 0.3).max(1.0) * 255.0).round() as usize).min(255)];
            for (ox, dst) in row.iter_mut().enumerate() {
                let xp = x + ox as f64 * dx;
                let dcx = fw * fx + xp * ax;
                let dcz = fw * fz + xp * az;
                let gx = cx + t * dcx;
                if t < 1e6 && gx <= wall {
                    *dst = pixel(
                        l2,
                        w >> 2,
                        h >> 2,
                        (cz + t * dcz - x0) * (k * 0.25),
                        (y0 - gx) * (k * 0.25),
                        dark,
                    );
                    continue;
                }
                let lam = if dcx > 1e-4 { (wall - cx) / dcx } else { -1.0 };
                let ht = ch - lam * dn;
                *dst = if lam > 0.0 && ht >= 0.0 && ht <= wh {
                    let y = (((wh - ht) * wk).floor() as usize).min(wr - 1);
                    let x = (((cz + lam * dcz) * wk + ww as f64 * 64.0).floor() as i32)
                        .rem_euclid(ww as i32) as usize;
                    fans[y * ww + x]
                } else if lam > 0.0 && ht < 0.0 {
                    dark
                } else {
                    sky_ink
                };
            }
        }
        out.as_ptr() as usize
    })
}
