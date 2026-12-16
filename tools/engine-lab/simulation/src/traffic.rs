//! Deterministic freight traffic reservation & time-space routing.
//!
//! Mirrors `src/engine/traffic.ts` and the cart advance equations in
//! `src/engine/simulation.ts` bit-for-bit, including walker cell occupancy,
//! swept half-slot AABB reservations, pause resumption, bounded backtracking
//! search, and automatic `FreightNetwork::detour` on conflict.

use std::collections::BTreeMap;

use crate::pathfinding::{SURFACE_DIRT, SURFACE_MASK, SURFACE_STONE, TileGrid};

pub const TICKS_PER_HOUR: i32 = 60;
pub const TICKS_PER_DAY: i32 = 24 * TICKS_PER_HOUR;
pub const SLOTS: usize = (TICKS_PER_DAY * 2) as usize; // 2880
pub const START_HOUR: i32 = 9;

const HALF_WIDTH: f64 = 0.275;
const HALF_LENGTH: f64 = 0.4;
const WALKER_RADIUS: f64 = 0.07;

const CART_STEP_ON_ROAD: f64 = 0.68;
const CART_STEP_PAVED: f64 = 0.8;
const CART_STEP_OFF_ROAD: f64 = 0.32;

const EMPTY_ENTRY: u64 = u64::MAX;

#[inline]
pub fn clock(tick: i32) -> usize {
    let raw = (tick + START_HOUR * TICKS_PER_HOUR) * 2;
    raw.rem_euclid(SLOTS as i32) as usize
}

#[inline]
fn js_round(x: f64) -> i32 {
    (x + 0.5).floor() as i32
}

#[derive(Clone, Copy)]
struct Rect {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}

#[derive(Clone, Copy)]
struct MotionStep {
    x: f64,
    z: f64,
    nx: f64,
    nz: f64,
    arrived: bool,
    horizontal: bool,
    stationary: bool,
}

impl MotionStep {
    #[inline]
    fn stopped(self) -> Self {
        Self {
            nx: self.x,
            nz: self.z,
            arrived: false,
            stationary: true,
            ..self
        }
    }
}

/// Compact open-addressed hash table mapping integer tiles `(tx, tz)` to a
/// 4×4 quarter-tile occupancy bitmask (16 bits). Replaces up to 20 quarter-tile
/// probes per half-step with 1–4 integer-tile probes while remaining bit-exact.
struct WalkerSet {
    table: Vec<u64>,
    mask: usize,
    len: usize,
}

impl WalkerSet {
    #[inline]
    fn encode_key(tx: i32, tz: i32) -> u64 {
        // Pack signed 24-bit tile coordinates cleanly into the upper 48 bits.
        (((tx as u32 & 0x00ff_ffff) as u64) << 40) | (((tz as u32 & 0x00ff_ffff) as u64) << 16)
    }

    fn from_frame(frame: &[f32]) -> Self {
        let segments = frame.len() / 5;
        if segments == 0 {
            return Self {
                table: Vec::new(),
                mask: 0,
                len: 0,
            };
        }
        // Each segment contributes up to 2 endpoints; keep load factor <= 0.5.
        let needed = (segments * 4).max(8);
        let cap = needed.next_power_of_two();
        let mut set = Self {
            table: vec![EMPTY_ENTRY; cap],
            mask: cap - 1,
            len: 0,
        };
        let mut i = 0usize;
        while i + 4 < frame.len() {
            for j in [i + 1, i + 3] {
                let fx = f64::from(frame[j]) * 4.0 + 0.5;
                let fz = f64::from(frame[j + 1]) * 4.0 + 0.5;
                if fx.fract() == 0.0 && fz.fract() == 0.0 {
                    set.insert_cell(fx as i32, fz as i32);
                }
            }
            i += 5;
        }
        set
    }

    #[inline]
    fn hash(key_hi: u64) -> usize {
        ((key_hi >> 16).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 32) as usize
    }

    #[inline]
    fn insert_cell(&mut self, x: i32, z: i32) {
        let tx = x >> 2;
        let tz = z >> 2;
        let bit = 1u64 << (((z & 3) << 2) | (x & 3));
        let key_hi = Self::encode_key(tx, tz);
        let mut idx = Self::hash(key_hi) & self.mask;
        loop {
            let entry = self.table[idx];
            if entry == EMPTY_ENTRY {
                self.table[idx] = key_hi | bit;
                self.len += 1;
                return;
            }
            if (entry & !0xffffu64) == key_hi {
                self.table[idx] = entry | bit;
                return;
            }
            idx = (idx + 1) & self.mask;
        }
    }

    #[inline]
    fn tile_bits(&self, tx: i32, tz: i32) -> u16 {
        let key_hi = Self::encode_key(tx, tz);
        let mut idx = Self::hash(key_hi) & self.mask;
        loop {
            let entry = self.table[idx];
            if entry == EMPTY_ENTRY {
                return 0;
            }
            if (entry & !0xffffu64) == key_hi {
                return (entry & 0xffff) as u16;
            }
            idx = (idx + 1) & self.mask;
        }
    }

    #[inline]
    fn is_blocked(&self, rect: &Rect) -> bool {
        if self.len == 0 {
            return false;
        }
        let x0 = ((rect.left - WALKER_RADIUS) * 4.0 + 0.5).ceil() as i32;
        let x1 = ((rect.right + WALKER_RADIUS) * 4.0 + 0.5).floor() as i32;
        let z0 = ((rect.top - WALKER_RADIUS) * 4.0 + 0.5).ceil() as i32;
        let z1 = ((rect.bottom + WALKER_RADIUS) * 4.0 + 0.5).floor() as i32;
        if x0 > x1 || z0 > z1 {
            return false;
        }
        let tx0 = x0 >> 2;
        let tx1 = x1 >> 2;
        let tz0 = z0 >> 2;
        let tz1 = z1 >> 2;
        for tz in tz0..=tz1 {
            let bz0 = (z0 - (tz << 2)).max(0) as u32;
            let bz1 = (z1 - (tz << 2)).min(3) as u32;
            let mut z_rows = 0u16;
            for bz in bz0..=bz1 {
                z_rows |= 0x000fu16 << (bz * 4);
            }
            for tx in tx0..=tx1 {
                let bits = self.tile_bits(tx, tz);
                if bits == 0 {
                    continue;
                }
                let bx0 = (x0 - (tx << 2)).max(0) as u32;
                let bx1 = (x1 - (tx << 2)).min(3) as u32;
                let row_cols = ((1u16 << (bx1 - bx0 + 1)) - 1) << bx0;
                // Replicate 4-bit column mask across all 4 rows, then intersect with active z rows.
                let query = (row_cols * 0x1111u16) & z_rows;
                if (bits & query) != 0 {
                    return true;
                }
            }
        }
        false
    }
}

#[derive(Clone)]
pub struct CartInput<'a> {
    pub id: u32,
    pub path_index: usize,
    pub step_progress: f64,
    pub x: f64,
    pub y: f64,
    pub outbound: bool,
    pub home_x: i32,
    pub home_y: i32,
    pub home_fp: i32,
    pub target_x: i32,
    pub target_y: i32,
    pub target_fp: i32,
    pub path: &'a [u32],
}

struct CartProbe<'a> {
    path: &'a [u32],
    path_index: usize,
    step_progress: f64,
    x: f64,
    y: f64,
}

impl<'a> CartProbe<'a> {
    fn advance(&mut self, grid: &TileGrid, cart_speed: f64) -> bool {
        let next_tile = self.path[self.path_index + 1] as usize;
        let rate = match grid.surface_at(next_tile) & SURFACE_MASK {
            SURFACE_STONE => CART_STEP_PAVED,
            SURFACE_DIRT => CART_STEP_ON_ROAD,
            _ => CART_STEP_OFF_ROAD,
        };
        self.step_progress += rate * cart_speed;
        let last = self.path.len() - 1;
        while self.step_progress >= 1.0 && self.path_index < last {
            self.step_progress -= 1.0;
            self.path_index += 1;
        }
        let width = grid.width();
        let pos_a = self.path[self.path_index] as usize;
        let ax = (pos_a % width) as f64;
        let ay = (pos_a / width) as f64;
        if let Some(&pos_b_u32) = self.path.get(self.path_index + 1) {
            let pos_b = pos_b_u32 as usize;
            let bx = (pos_b % width) as f64;
            let by = (pos_b / width) as f64;
            self.x = ax + (bx - ax) * self.step_progress;
            self.y = ay + (by - ay) * self.step_progress;
            false
        } else {
            self.x = ax;
            self.y = ay;
            true
        }
    }
}

pub struct TrafficEngine {
    grid: TileGrid,
    walkers: Vec<Option<WalkerSet>>,
    pauses: BTreeMap<u32, Vec<i32>>,
    // Output buffers packed for zero-copy reading across the Wasm boundary.
    pub allowed: Vec<u32>,
    /// Stride 6 per moving cart: `[id, x, z, nx, nz, flags]`.
    /// `flags`: bit 0 = arrived, bit 1 = horizontal, bit 2 = stationary.
    pub moving: Vec<f64>,
    /// Encoded `[cart_id, path_len, tile0, tile1, ...]` for detoured carts.
    pub reroutes: Vec<u32>,
    /// Encoded `[cart_id, count, pause0, pause1, ...]`.
    pub pauses_flat: Vec<i32>,
    pub waiting: u32,
    pub detours: u32,
    // Reused scratch buffers.
    reserved: Vec<Vec<Rect>>,
    failed_gen: Vec<u32>,
    failed_stamp: u32,
}

impl TrafficEngine {
    pub fn new(width: usize, height: usize, surface: &[u8]) -> Self {
        let mut walkers = Vec::with_capacity(SLOTS);
        walkers.resize_with(SLOTS, || None);
        Self {
            grid: TileGrid::new(width, height, surface),
            walkers,
            pauses: BTreeMap::new(),
            allowed: Vec::new(),
            moving: Vec::new(),
            reroutes: Vec::new(),
            pauses_flat: Vec::new(),
            waiting: 0,
            detours: 0,
            reserved: Vec::new(),
            failed_gen: vec![0; 256 * 16],
            failed_stamp: 0,
        }
    }

    pub fn set_initial_pauses(&mut self, flat: &[i32]) {
        self.pauses.clear();
        let mut i = 0usize;
        while i + 1 < flat.len() {
            let id = flat[i] as u32;
            let count = flat[i + 1].max(0) as usize;
            i += 2;
            let end = (i + count).min(flat.len());
            if end > i {
                self.pauses.insert(id, flat[i..end].to_vec());
            }
            i = end;
        }
    }

    pub fn has_walker_slot(&self, slot: usize) -> bool {
        self.walkers.get(slot).and_then(|s| s.as_ref()).is_some()
    }

    pub fn set_walker_frame(&mut self, slot: usize, frame: &[f32]) {
        if slot < SLOTS {
            self.walkers[slot] = Some(WalkerSet::from_frame(frame));
        }
    }

    pub fn route_tick(&mut self, tick: i32, cart_speed: f64, carts: &[CartInput<'_>]) {
        self.allowed.clear();
        self.moving.clear();
        self.reroutes.clear();
        self.pauses_flat.clear();
        self.waiting = 0;
        self.detours = 0;
        for slot_rects in &mut self.reserved {
            slot_rects.clear();
        }

        let first = clock(tick - 1);
        let previous = std::mem::take(&mut self.pauses);

        // Sort indices: underway first, then cart.id ascending.
        let mut order: Vec<usize> = (0..carts.len()).collect();
        order.sort_by(|&a, &b| {
            let ua = carts[a].path_index > 0 || carts[a].step_progress > 0.0;
            let ub = carts[b].path_index > 0 || carts[b].step_progress > 0.0;
            ub.cmp(&ua).then_with(|| carts[a].id.cmp(&carts[b].id))
        });

        let width = self.grid.width() as i32;
        let mut steps: Vec<MotionStep> = Vec::new();
        let mut trip: Vec<Rect> = Vec::new();
        let mut pauses: Vec<i32> = Vec::new();

        for cart_idx in order {
            let cart = &carts[cart_idx];
            if cart.path_index + 1 >= cart.path.len() {
                continue;
            }
            let is_underway = cart.path_index > 0 || cart.step_progress > 0.0;
            let cart_id = cart.id;

            let mut conflict: i32 = -1;
            let mut furthest: i32 = -1;
            steps.clear();
            trip.clear();
            pauses.clear();

            let booked = previous.get(&cart_id).map(Vec::as_slice).unwrap_or(&[]);

            let mut probe = CartProbe {
                path: cart.path,
                path_index: cart.path_index,
                step_progress: cart.step_progress,
                x: cart.x,
                y: cart.y,
            };

            let resumed = if is_underway {
                let mut ok = true;
                let mut i = 0usize;
                let mut t = tick;
                loop {
                    let step =
                        get_or_advance_step(&self.grid, cart_speed, &mut probe, &mut steps, i);
                    let wait = booked.contains(&t);
                    let candidate = if wait { step.stopped() } else { step };
                    let idx = (2 * (t - tick)) as usize;
                    if !check_clear(
                        &self.walkers,
                        &self.reserved,
                        first,
                        width,
                        candidate,
                        idx,
                        &mut trip,
                        &mut furthest,
                        &mut conflict,
                    ) {
                        ok = false;
                        break;
                    }
                    if !wait && step.arrived {
                        trip.truncate(idx + 2);
                        break;
                    }
                    if wait {
                        pauses.push(t);
                    } else {
                        i += 1;
                    }
                    t += 1;
                }
                ok
            } else {
                false
            };

            let mut routed = resumed;
            let mut rerouted_path: Option<Vec<u32>> = None;

            if !routed {
                pauses.clear();
                self.bump_failed_stamp();
                routed = search_schedule(
                    &self.grid,
                    &self.walkers,
                    &self.reserved,
                    &mut self.failed_gen,
                    self.failed_stamp,
                    cart_speed,
                    tick,
                    first,
                    width,
                    is_underway,
                    &mut probe,
                    &mut steps,
                    &mut trip,
                    &mut pauses,
                    &mut furthest,
                    &mut conflict,
                    0,
                    0,
                );

                if !routed
                    && !is_underway
                    && ((tick + cart_id as i32) % 4 == 0)
                    && let Some(alt_path) = self.grid.freight_detour(
                        cart.home_x,
                        cart.home_y,
                        cart.home_fp,
                        cart.target_x,
                        cart.target_y,
                        cart.target_fp,
                        cart.outbound,
                        cart.path,
                        conflict,
                    )
                {
                    let start_tile = alt_path[0] as usize;
                    let sx = (start_tile % self.grid.width()) as f64;
                    let sy = (start_tile / self.grid.width()) as f64;
                    let mut alt_probe = CartProbe {
                        path: &alt_path,
                        path_index: cart.path_index,
                        step_progress: cart.step_progress,
                        x: sx,
                        y: sy,
                    };
                    steps.clear();
                    trip.clear();
                    pauses.clear();
                    self.bump_failed_stamp();
                    if search_schedule(
                        &self.grid,
                        &self.walkers,
                        &self.reserved,
                        &mut self.failed_gen,
                        self.failed_stamp,
                        cart_speed,
                        tick,
                        first,
                        width,
                        false,
                        &mut alt_probe,
                        &mut steps,
                        &mut trip,
                        &mut pauses,
                        &mut furthest,
                        &mut conflict,
                        0,
                        0,
                    ) {
                        self.detours += 1;
                        rerouted_path = Some(alt_path);
                        routed = true;
                    }
                }

                if !routed && is_underway {
                    let first_step = steps[0].stopped();
                    if check_clear(
                        &self.walkers,
                        &self.reserved,
                        first,
                        width,
                        first_step,
                        0,
                        &mut trip,
                        &mut furthest,
                        &mut conflict,
                    ) {
                        trip.truncate(2);
                        pauses.push(tick);
                        routed = true;
                    }
                }
            }

            if !routed {
                self.waiting += 1;
                continue;
            }

            if let Some(new_path) = rerouted_path {
                self.reroutes.push(cart_id);
                self.reroutes.push(new_path.len() as u32);
                self.reroutes.extend_from_slice(&new_path);
            }

            if self.reserved.len() < trip.len() {
                self.reserved.resize_with(trip.len(), Vec::new);
            }
            for (i, &rect) in trip.iter().enumerate() {
                self.reserved[i].push(rect);
            }

            let wait_now = pauses.contains(&tick);
            let future: Vec<i32> = pauses.iter().copied().filter(|&t| t > tick).collect();
            if !future.is_empty() {
                self.pauses_flat.push(cart_id as i32);
                self.pauses_flat.push(future.len() as i32);
                self.pauses_flat.extend_from_slice(&future);
                self.pauses.insert(cart_id, future);
            }
            if !wait_now {
                self.allowed.push(cart_id);
            } else {
                self.waiting += 1;
            }
            let step0 = if wait_now {
                steps[0].stopped()
            } else {
                steps[0]
            };
            let flags = (u32::from(step0.arrived))
                | (u32::from(step0.horizontal) << 1)
                | (u32::from(step0.stationary) << 2);
            self.moving.extend_from_slice(&[
                f64::from(cart_id),
                step0.x,
                step0.z,
                step0.nx,
                step0.nz,
                f64::from(flags),
            ]);
        }

        // Evict consumed walker slots just like JS (`first` and `first + 1`).
        if first < SLOTS {
            self.walkers[first] = None;
        }
        if first + 1 < SLOTS {
            self.walkers[first + 1] = None;
        }
    }

    fn bump_failed_stamp(&mut self) {
        self.failed_stamp = self.failed_stamp.wrapping_add(1);
        if self.failed_stamp == 0 {
            self.failed_gen.fill(0);
            self.failed_stamp = 1;
        }
    }
}

#[inline]
fn get_or_advance_step(
    grid: &TileGrid,
    cart_speed: f64,
    probe: &mut CartProbe<'_>,
    steps: &mut Vec<MotionStep>,
    i: usize,
) -> MotionStep {
    if i >= steps.len() {
        let x = probe.x;
        let z = probe.y;
        let arrived = probe.advance(grid, cart_speed);
        let horizontal = (probe.x - x).abs() > (probe.y - z).abs();
        steps.push(MotionStep {
            x,
            z,
            nx: probe.x,
            nz: probe.y,
            arrived,
            horizontal,
            stationary: false,
        });
    }
    steps[i]
}

#[allow(clippy::too_many_arguments)]
fn check_clear(
    walkers: &[Option<WalkerSet>],
    reserved: &[Vec<Rect>],
    first: usize,
    width: i32,
    step: MotionStep,
    index: usize,
    trip: &mut Vec<Rect>,
    furthest: &mut i32,
    conflict: &mut i32,
) -> bool {
    let dx = (step.nx - step.x) / 2.0;
    let dz = (step.nz - step.z) / 2.0;
    let cart_x = if step.horizontal {
        HALF_LENGTH
    } else {
        HALF_WIDTH
    };
    let cart_z = if step.horizontal {
        HALF_WIDTH
    } else {
        HALF_LENGTH
    };

    for h in 0..2 {
        let slot = (first + index + h) % SLOTS;
        let rect = Rect {
            left: step.x + (h as f64) * dx + dx.min(0.0) - cart_x,
            right: step.x + (h as f64) * dx + dx.max(0.0) + cart_x,
            top: step.z + (h as f64) * dz + dz.min(0.0) - cart_z,
            bottom: step.z + (h as f64) * dz + dz.max(0.0) + cart_z,
        };
        if let Some(Some(wset)) = walkers.get(slot)
            && wset.is_blocked(&rect)
        {
            reject(index + h, rect, width, furthest, conflict);
            return false;
        }
        if let Some(res) = reserved.get(index + h)
            && res.iter().any(|r| {
                rect.left <= r.right
                    && rect.right >= r.left
                    && rect.top <= r.bottom
                    && rect.bottom >= r.top
            })
        {
            reject(index + h, rect, width, furthest, conflict);
            return false;
        }
        let pos = index + h;
        if pos >= trip.len() {
            trip.resize(
                pos + 1,
                Rect {
                    left: 0.0,
                    right: 0.0,
                    top: 0.0,
                    bottom: 0.0,
                },
            );
        }
        trip[pos] = rect;
    }
    true
}

#[inline]
fn reject(t: usize, rect: Rect, width: i32, furthest: &mut i32, conflict: &mut i32) {
    let t_i32 = t as i32;
    if t_i32 > *furthest {
        *furthest = t_i32;
        *conflict = js_round((rect.left + rect.right) / 2.0)
            + width * js_round((rect.top + rect.bottom) / 2.0);
    }
}

#[allow(clippy::too_many_arguments)]
fn search_schedule(
    grid: &TileGrid,
    walkers: &[Option<WalkerSet>],
    reserved: &[Vec<Rect>],
    failed_gen: &mut [u32],
    failed_stamp: u32,
    cart_speed: f64,
    tick: i32,
    first: usize,
    width: i32,
    is_underway: bool,
    probe: &mut CartProbe<'_>,
    steps: &mut Vec<MotionStep>,
    trip: &mut Vec<Rect>,
    pauses: &mut Vec<i32>,
    furthest: &mut i32,
    conflict: &mut i32,
    i: usize,
    delay: usize,
) -> bool {
    let t = (i + delay) * 2;
    let memo_key = i * 16 + delay;
    if i < 256 && failed_gen[memo_key] == failed_stamp {
        return false;
    }
    let step = get_or_advance_step(grid, cart_speed, probe, steps, i);
    if i >= 256 {
        let mut j = i;
        loop {
            let tail = get_or_advance_step(grid, cart_speed, probe, steps, j);
            if !check_clear(
                walkers,
                reserved,
                first,
                width,
                tail,
                2 * (j + delay),
                trip,
                furthest,
                conflict,
            ) {
                return false;
            }
            if tail.arrived {
                trip.truncate(2 * (j + delay + 1));
                return true;
            }
            j += 1;
        }
    }

    if check_clear(
        walkers, reserved, first, width, step, t, trip, furthest, conflict,
    ) {
        if step.arrived {
            trip.truncate(t + 2);
            return true;
        }
        if search_schedule(
            grid,
            walkers,
            reserved,
            failed_gen,
            failed_stamp,
            cart_speed,
            tick,
            first,
            width,
            is_underway,
            probe,
            steps,
            trip,
            pauses,
            furthest,
            conflict,
            i + 1,
            delay,
        ) {
            return true;
        }
    }

    if delay < 6
        && (i > 0 || is_underway)
        && check_clear(
            walkers,
            reserved,
            first,
            width,
            step.stopped(),
            t,
            trip,
            furthest,
            conflict,
        )
        && search_schedule(
            grid,
            walkers,
            reserved,
            failed_gen,
            failed_stamp,
            cart_speed,
            tick,
            first,
            width,
            is_underway,
            probe,
            steps,
            trip,
            pauses,
            furthest,
            conflict,
            i,
            delay + 1,
        )
    {
        pauses.push(tick + (i as i32) + (delay as i32));
        return true;
    }

    failed_gen[memo_key] = failed_stamp;
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pathfinding::{FLAG_FINISHED_ROAD, SURFACE_DIRT};

    #[test]
    fn opposing_carts_take_turns() {
        let mut surface = vec![SURFACE_DIRT | FLAG_FINISHED_ROAD; 10 * 10];
        surface[0] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
        let mut engine = TrafficEngine::new(10, 10, &surface);
        let route_a = [33, 34, 35];
        let route_b = [35, 34, 33];
        let carts = vec![
            CartInput {
                id: 1,
                path_index: 0,
                step_progress: 0.0,
                x: 3.0,
                y: 3.0,
                outbound: true,
                home_x: 1,
                home_y: 3,
                home_fp: 2,
                target_x: 6,
                target_y: 3,
                target_fp: 2,
                path: &route_a,
            },
            CartInput {
                id: 2,
                path_index: 0,
                step_progress: 0.0,
                x: 5.0,
                y: 3.0,
                outbound: true,
                home_x: 6,
                home_y: 3,
                home_fp: 2,
                target_x: 1,
                target_y: 3,
                target_fp: 2,
                path: &route_b,
            },
        ];
        engine.route_tick(1, 1.0, &carts);
        assert_eq!(engine.allowed, vec![1]);
        assert_eq!(engine.waiting, 1);
    }
}
