//! The sea shader reads ground height and distance to the closest land or quay.
//! Keep the sampled island here so a new pier only sends four numbers over Wasm.
const SHELF_PASSES: usize = 26;

pub(super) struct Coast {
    width: usize,
    scale: f32,
    land: Vec<bool>,
    pixels: Vec<u16>,
    distances: Vec<f32>,
}

// The original map truncates f32 to binary16, including subnormal heights.
fn half(value: f32) -> u16 {
    let bits = value.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exponent = ((bits >> 23) & 255) as i32 - 127;
    let fraction = bits & 0x7f_ffff;
    sign | match exponent {
        ..=-25 => 0,
        -24..=-15 => ((fraction | 0x80_0000) >> (-exponent - 1)) as u16,
        -14..=15 => (((exponent + 15) as u16) << 10) | (fraction >> 13) as u16,
        _ => 0x7bff,
    }
}

// Lower envelope of the squared-distance parabolas along one row or column.
// Empty rows remain at the finite sentinel until the other pass finds land.
fn sweep(row: &mut [f32], sites: &mut [(usize, f32, f64)]) {
    let mut last = 0;
    sites[0] = (0, row[0], f64::NEG_INFINITY);
    for (q, &cost) in row.iter().enumerate().skip(1) {
        loop {
            let (p, previous, start) = sites[last];
            let crossing =
                0.5 * ((p + q) as f64 + (cost as f64 - previous as f64) / (q - p) as f64);
            if crossing > start {
                last += 1;
                sites[last] = (q, cost, crossing);
                break;
            }
            last -= 1;
        }
    }
    let mut at = 0;
    for (q, cost) in row.iter_mut().enumerate() {
        while at < last && sites[at + 1].2 < q as f64 {
            at += 1;
        }
        let (p, base, _) = sites[at];
        *cost = base + q.abs_diff(p).pow(2) as f32;
    }
}

/// Averages every value with its neighbours, first along the rows, then down the
/// columns. Edges average what they have.
fn blur(values: &mut [f32], scratch: &mut [f32], w: usize, h: usize) {
    for (row, out) in values.chunks_exact(w).zip(scratch.chunks_exact_mut(w)) {
        if w < 2 {
            out.copy_from_slice(row);
            continue;
        }
        out[0] = (row[0] + row[1]) / 2.;
        out[w - 1] = (row[w - 2] + row[w - 1]) / 2.;
        for (o, n) in out[1..w - 1].iter_mut().zip(row.windows(3)) {
            *o = (n[0] + n[1] + n[2]) * (1. / 3.);
        }
    }
    for (y, out) in values.chunks_exact_mut(w).enumerate() {
        let from = y.saturating_sub(1);
        let to = (y + 1).min(h - 1);
        out.copy_from_slice(&scratch[from * w..][..w]);
        for j in from + 1..=to {
            for (o, v) in out.iter_mut().zip(&scratch[j * w..][..w]) {
                *o += v;
            }
        }
        let share = 1. / (to - from + 1) as f32;
        out.iter_mut().for_each(|o| *o *= share);
    }
}

impl Coast {
    pub fn new(width: usize, scale: f32, heights: &[f32]) -> Self {
        let h = heights.len() / width.max(1);
        // Smooth the display depth channel across the shoreline (4 passes of 3x3 box blur, clamping
        // dry land softly to <= 0.25) while keeping `self.land` from exact raw heights so coves have
        // rounded natural contours instead of right-angled tile steps.
        let mut smooth: Vec<f32> = heights.iter().map(|&v| v.min(0.25)).collect();
        let mut scratch = smooth.clone();
        let mut shelf = Vec::new();
        // The shelf falls away over several tiles, so the open sea begins
        // without the corners of the tile map. Shores and quays stay crisp.
        for pass in 0..4 + SHELF_PASSES {
            if pass == 4 {
                shelf.clone_from(&smooth);
            }
            blur(&mut smooth, &mut scratch, width, h);
        }
        for (wide, near) in smooth.iter_mut().zip(&shelf) {
            let deep = ((-near - 0.16) / 0.34).clamp(0., 1.);
            *wide = near + (*wide - near) * deep * deep * (3. - 2. * deep);
        }
        let mut pixels = vec![0; heights.len() * 2];
        for (pair, &height) in pixels.chunks_exact_mut(2).zip(&smooth) {
            pair[0] = half(height);
        }
        Self {
            width,
            scale,
            pixels,
            land: heights.iter().map(|&y| y > 0.).collect(),
            distances: vec![0.; heights.len()],
        }
    }

    pub fn bake(&mut self, walls: &[f32]) -> &[u16] {
        let w = self.width;
        let h = self.distances.len() / w;
        let s = self.scale;
        let d = &mut self.distances;
        for (cost, &land) in d.iter_mut().zip(&self.land) {
            *cost = if land { 0. } else { 1e9 };
        }
        for wall in walls.chunks_exact(4) {
            let cx = (wall[0] + 8.5) * s - 0.5;
            let cy = (wall[1] + 8.5) * s - 0.5;
            let radius = wall[2] * s;
            for y in (cy - radius).ceil() as usize..=((cy + radius).floor() as usize).min(h - 1) {
                for x in (cx - radius).ceil() as usize..=((cx + radius).floor() as usize).min(w - 1)
                {
                    if wall[3] == 0.
                        || (x as f32 - cx).powi(2) + (y as f32 - cy).powi(2) < radius * radius
                    {
                        d[y * w + x] = 0.;
                    }
                }
            }
        }
        let mut sites = vec![(0, 0., 0.); w.max(h)];
        let mut column = vec![0.; h];
        for x in 0..w {
            for y in 0..h {
                column[y] = d[y * w + x];
            }
            sweep(&mut column, &mut sites);
            for y in 0..h {
                d[y * w + x] = column[y];
            }
        }
        for row in d.chunks_exact_mut(w) {
            sweep(row, &mut sites);
            for v in row {
                *v = (v.sqrt() / s).min(40.);
            }
        }
        // Smooth a copy for the foam, keeping exact distances for mirror culling.
        for y in 0..h {
            for x in 0..w {
                let mut sum = 0_f64;
                let mut n = 0;
                for j in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                    for i in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                        sum += d[j * w + i] as f64;
                        n += 1;
                    }
                }
                self.pixels[2 * (y * w + x) + 1] = half((sum / n as f64) as f32);
            }
        }
        &self.pixels
    }

    pub fn visible(&self, frame: &[f32]) -> bool {
        let inv = &frame[16..32];
        let eye = &frame[48..51];
        let w = self.width;
        for j in 0..7 {
            for i in 0..9 {
                let u = i as f32 / 4. - 1.;
                let v = j as f32 / 3. - 1.;
                let project =
                    |k: usize| inv[k] * u + inv[k + 4] * v + inv[k + 8] * 0.5 + inv[k + 12];
                let weight = project(3);
                let dy = project(1) - eye[1] * weight;
                if dy >= -0.001 * weight {
                    continue;
                }
                let index = |k| {
                    let p = eye[k] - (project(k) - eye[k] * weight) * eye[1] / dy;
                    ((p + 8.5) * self.scale).floor() as i32
                };
                let (x, y) = (index(0), index(2));
                if x < 0 || y < 0 || x as usize >= w || y as usize >= self.distances.len() / w {
                    continue;
                }
                if let Some(&d) = self.distances.get(y as usize * w + x as usize) {
                    if d > 0. && d < 14. {
                        return true;
                    }
                }
            }
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heights_use_truncated_half_floats() {
        for (f, bits) in [
            (-0.0, 0x8000),
            (-0.9, 0xbb33),
            (1.0, 0x3c00),
            (40.0, 0x5100),
            (2_f32.powi(-24), 1),
            (2_f32.powi(-25), 0),
            (2_f32.powi(-14), 0x400),
        ] {
            assert_eq!(half(f), bits);
        }
    }

    #[test]
    fn rectangular_island_matches_brute_force_through_edits() {
        let w = 51;
        let h = 38;
        let mut heights = vec![-0.9; w * h];
        heights[0] = 0.000000001;
        heights[w * h - 1] = 0.1;
        let mut coast = Coast::new(w, 2., &heights);
        let empty = coast.bake(&[]).to_vec();
        let walls = [1., 2., 1.5, 0., 10., 6., 1.5, 1.];
        coast.bake(&walls);
        let mut land = Vec::new();
        for j in 0..h {
            for i in 0..w {
                let x = (i as f32 + 0.5) / 2. - 8.5;
                let y = (j as f32 + 0.5) / 2. - 8.5;
                if heights[j * w + i] > 0.
                    || ((x - 1.).abs() <= 1.5 && (y - 2.).abs() <= 1.5)
                    || (x - 10.).hypot(y - 6.) < 1.5
                {
                    land.push((i, j));
                }
            }
        }
        for y in 0..h {
            for x in 0..w {
                let expected = land
                    .iter()
                    .map(|&(i, j)| (x.abs_diff(i) as f32).hypot(y.abs_diff(j) as f32) * 0.5)
                    .fold(40., f32::min);
                assert!((coast.distances[y * w + x] - expected).abs() < 0.00001);
            }
        }
        assert_eq!(coast.bake(&[]), empty);
    }

    #[test]
    fn reflections_require_a_downward_view_over_shallow_water() {
        let mut coast = Coast::new(48, 2., &[-0.9; 48 * 48]);
        let mut frame = [0.; 51];
        frame[31] = 1.;
        frame[49] = 5.;
        coast.bake(&[]);
        assert!(!coast.visible(&frame));
        coast.bake(&[3., 0., 1., 0.]);
        assert!(coast.visible(&frame));
        frame[29] = 7.;
        assert!(!coast.visible(&frame));
    }

    fn decode_half(bits: u16) -> f32 {
        let sign = if bits & 0x8000 != 0 { -1.0_f32 } else { 1.0 };
        let exp = ((bits >> 10) & 0x1f) as i32;
        let frac = (bits & 0x03ff) as f32;
        if exp == 0 {
            sign * frac * 2_f32.powi(-24)
        } else {
            sign * (1.0 + frac / 1024.0) * 2_f32.powi(exp - 15)
        }
    }

    #[test]
    fn smoothed_depth_keeps_deep_quay_walls_and_feathers_sloping_beaches() {
        let w = 24;
        let h = 24;
        // Left half: deep quay drop (-0.9 right against +0.5 wall).
        let mut quay = vec![-0.9_f32; w * h];
        for y in 0..h {
            for x in 0..12 {
                quay[y * w + x] = 0.5;
            }
        }
        let coast_quay = Coast::new(w, 4., &quay);
        // Raw land flags stay exact on the wall boundary.
        assert!(coast_quay.land[12 * w + 11]);
        assert!(!coast_quay.land[12 * w + 12]);
        // Just seaward of the wall, display depth (-height) stays full-bodied (>= 0.22).
        let quay_depth = -decode_half(coast_quay.pixels[2 * (12 * w + 12)]);
        assert!(
            quay_depth >= 0.22,
            "expected quay wall water depth >= 0.22, got {quay_depth}"
        );

        // Sloping beach crossing from +0.35 down to -0.35 across x = 6..18.
        let mut beach = vec![0.0_f32; w * h];
        for y in 0..h {
            for x in 0..w {
                beach[y * w + x] = (12.0 - x as f32) * 0.06;
            }
        }
        let coast_beach = Coast::new(w, 4., &beach);
        let waterline_depth = (-decode_half(coast_beach.pixels[2 * (12 * w + 12)])).max(0.0);
        let seaward_depth = (-decode_half(coast_beach.pixels[2 * (12 * w + 15)])).max(0.0);
        assert!(
            waterline_depth < 0.05,
            "expected sloping beach to reach near-zero depth at waterline, got {waterline_depth}"
        );
        assert!(
            seaward_depth > 0.12 && seaward_depth < 0.30,
            "expected beach depth to rise gently offshore, got {seaward_depth}"
        );
    }
}
