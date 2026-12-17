//! Production simulation acceleration kernel for Hafenkrone.
//!
//! Provides deterministic Rust/Wasm implementations of:
//! - Weighted grid pathfinding (`findTilePath`) and freight detours (`FreightNetwork::detour`)
//! - Time-space freight traffic reservation and routing (`Traffic::route`)
//! - Economy summary and prosperity aggregation (`computeEconomySummary` / `prosperityDetail`)

pub mod economy;
pub mod pathfinding;
pub mod traffic;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

use crate::economy::{compute_economy, compute_prosperity};
use crate::pathfinding::TileGrid;
use crate::traffic::{CartInput, TrafficEngine};

/// Stateful grid pathfinder reused across queries for an island map.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct WasmPathfinder {
    grid: TileGrid,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl WasmPathfinder {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(width: usize, height: usize, surface: &[u8]) -> Self {
        Self {
            grid: TileGrid::new(width, height, surface),
        }
    }

    pub fn update_grid(&mut self, width: usize, height: usize, surface: &[u8]) {
        self.grid.update(width, height, surface);
    }

    /// Returns tile indices `[t0, t1, ...]` or empty `Vec` if unreachable.
    pub fn find_tile_path(
        &mut self,
        starts: &[u32],
        goals: &[u32],
        max_cost: i32,
        penalties: Option<Vec<u8>>,
    ) -> Vec<u32> {
        self.grid
            .find_tile_path(starts, goals, max_cost, penalties.as_deref())
            .unwrap_or_default()
    }

    /// Returns alternate tile indices `[t0, t1, ...]` or empty `Vec` if no detour exists.
    #[allow(clippy::too_many_arguments)]
    pub fn freight_detour(
        &mut self,
        home_x: i32,
        home_y: i32,
        home_fp: i32,
        target_x: i32,
        target_y: i32,
        target_fp: i32,
        outbound: bool,
        cart_path: &[u32],
        blocked: i32,
    ) -> Vec<u32> {
        self.grid
            .freight_detour(
                home_x, home_y, home_fp, target_x, target_y, target_fp, outbound, cart_path,
                blocked,
            )
            .unwrap_or_default()
    }
}

/// Stateful time-space cart traffic router paired with one `Day` walker plan.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct WasmTraffic {
    engine: TrafficEngine,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl WasmTraffic {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(width: usize, height: usize, surface: &[u8], initial_pauses: &[i32]) -> Self {
        let mut engine = TrafficEngine::new(width, height, surface);
        engine.set_initial_pauses(initial_pauses);
        Self { engine }
    }

    pub fn has_walker_slot(&self, slot: usize) -> bool {
        self.engine.has_walker_slot(slot)
    }

    pub fn set_walker_frame(&mut self, slot: usize, frame: &[f32]) {
        self.engine.set_walker_frame(slot, frame);
    }

    /// Routes all carts for one simulation tick.
    ///
    /// - `cart_ints`: stride 10 per cart `[id, path_index, outbound, home_x, home_y, home_fp, target_x, target_y, target_fp, path_len]`
    /// - `cart_floats`: stride 3 per cart `[step_progress, x, y]`
    /// - `cart_paths`: concatenated tile indices across all carts
    pub fn route_tick(
        &mut self,
        tick: i32,
        cart_speed: f64,
        cart_ints: &[i32],
        cart_floats: &[f64],
        cart_paths: &[u32],
    ) {
        const INT_STRIDE: usize = 10;
        const FLOAT_STRIDE: usize = 3;
        let count = (cart_ints.len() / INT_STRIDE).min(cart_floats.len() / FLOAT_STRIDE);
        let mut carts = Vec::with_capacity(count);
        let mut path_offset = 0usize;
        for i in 0..count {
            let ib = i * INT_STRIDE;
            let fb = i * FLOAT_STRIDE;
            let path_len = cart_ints[ib + 9].max(0) as usize;
            let end = (path_offset + path_len).min(cart_paths.len());
            carts.push(CartInput {
                id: cart_ints[ib] as u32,
                path_index: cart_ints[ib + 1].max(0) as usize,
                outbound: cart_ints[ib + 2] != 0,
                home_x: cart_ints[ib + 3],
                home_y: cart_ints[ib + 4],
                home_fp: cart_ints[ib + 5],
                target_x: cart_ints[ib + 6],
                target_y: cart_ints[ib + 7],
                target_fp: cart_ints[ib + 8],
                step_progress: cart_floats[fb],
                x: cart_floats[fb + 1],
                y: cart_floats[fb + 2],
                path: &cart_paths[path_offset..end],
            });
            path_offset = end;
        }
        self.engine.route_tick(tick, cart_speed, &carts);
    }

    pub fn waiting(&self) -> u32 {
        self.engine.waiting
    }

    pub fn detours(&self) -> u32 {
        self.engine.detours
    }

    pub fn allowed(&self) -> Vec<u32> {
        self.engine.allowed.clone()
    }

    pub fn moving(&self) -> Vec<f64> {
        self.engine.moving.clone()
    }

    pub fn reroutes(&self) -> Vec<u32> {
        self.engine.reroutes.clone()
    }

    pub fn pauses(&self) -> Vec<i32> {
        self.engine.pauses_flat.clone()
    }
}

/// Computes `prosperityDetail` and returns `[tavern_houses, guildhall_houses, bonus, served_houses, served_residents]`.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn wasm_prosperity_detail(buildings: &[i32], has_bread: bool, has_cider: bool) -> Vec<i32> {
    let p = compute_prosperity(buildings, has_bread, has_cider);
    vec![
        p.tavern_houses,
        p.guildhall_houses,
        p.bonus,
        p.served_houses,
        p.served_residents,
    ]
}

/// Computes `computeEconomySummary` and returns 10 `i32`s:
/// `[taxIncomePerCycle, upkeepPerCycle, prosperityPerCycle, residentShare, netPerCycle, pop1, pop2, pop3, totalPop, storageCapacity]`.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
#[allow(clippy::too_many_arguments)]
pub fn wasm_economy_summary(
    buildings: &[i32],
    tax_level: u32,
    mode: u32,
    has_markets_discovery: bool,
    has_depots_discovery: bool,
    has_island_honor: bool,
    neighborhood_tax: i32,
    neighborhood_storage: i32,
    has_bread: bool,
    has_cider: bool,
) -> Vec<i32> {
    let r = compute_economy(
        buildings,
        tax_level,
        mode,
        has_markets_discovery,
        has_depots_discovery,
        has_island_honor,
        neighborhood_tax,
        neighborhood_storage,
        has_bread,
        has_cider,
    );
    vec![
        r.tax_income_per_cycle,
        r.upkeep_per_cycle,
        r.prosperity_per_cycle,
        r.resident_share,
        r.net_per_cycle,
        r.pop_tier_1,
        r.pop_tier_2,
        r.pop_tier_3,
        r.total_population,
        r.storage_capacity,
    ]
}
