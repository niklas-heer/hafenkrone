//! Deterministic weighted grid pathfinding and freight detours.
//!
//! Mirrors `src/engine/pathfinding.ts` and `src/engine/freight.ts` bit-for-bit,
//! preserving direction scan order `[N, E, S, W]`, fine-grid costs (`stone=1`,
//! `dirt=2`, `ground=6`), classic budget scaling (`CLASSIC_UNIT=2`), and
//! discovery-order tie breaking.

/// Surface byte encoding per map tile:
/// - bits 0..=2: terrain/walkability kind
///   - `0`: water / non-land (impassable)
///   - `1`: stone road (`PATH_COST.stone = 1`)
///   - `2`: dirt road (`PATH_COST.dirt = 2`)
///   - `6`: open land (`PATH_COST.ground = 6`)
///   - `7`: land tile occupied by a non-road building (passable only as goal at cost 2)
/// - bit 3 (`0x08`): finished road (`type === "road" && buildProgress >= 100`)
pub const SURFACE_MASK: u8 = 0x07;
pub const SURFACE_WATER: u8 = 0;
pub const SURFACE_STONE: u8 = 1;
pub const SURFACE_DIRT: u8 = 2;
pub const SURFACE_GROUND: u8 = 6;
pub const SURFACE_BUILDING: u8 = 7;
pub const FLAG_FINISHED_ROAD: u8 = 0x08;

pub const PATH_COST_STONE: i32 = 1;
pub const PATH_COST_DIRT: i32 = 2;
pub const PATH_COST_GROUND: i32 = 6;
pub const CLASSIC_UNIT: i32 = PATH_COST_DIRT;

const DIRS: [(i32, i32); 4] = [(0, -1), (1, 0), (0, 1), (-1, 0)];

pub struct TileGrid {
    width: usize,
    height: usize,
    surface: Vec<u8>,
    road_cost: Vec<u8>,
    ground_cost: Vec<u8>,
    dist: Vec<i32>,
    prev: Vec<i32>,
    seen: Vec<u32>,
    goal_mark: Vec<u32>,
    generation: u32,
    buckets: Vec<Vec<usize>>,
}

impl TileGrid {
    pub fn new(width: usize, height: usize, surface: &[u8]) -> Self {
        let mut grid = Self {
            width: 0,
            height: 0,
            surface: Vec::new(),
            road_cost: Vec::new(),
            ground_cost: Vec::new(),
            dist: Vec::new(),
            prev: Vec::new(),
            seen: Vec::new(),
            goal_mark: Vec::new(),
            generation: 0,
            buckets: Vec::new(),
        };
        grid.update(width, height, surface);
        grid
    }

    pub fn update(&mut self, width: usize, height: usize, surface: &[u8]) {
        let count = width.saturating_mul(height);
        self.width = width;
        self.height = height;
        self.surface.clear();
        self.surface.resize(count, SURFACE_WATER);
        let copy_len = count.min(surface.len());
        self.surface[..copy_len].copy_from_slice(&surface[..copy_len]);

        self.road_cost.clear();
        self.road_cost.resize(count, 255);
        self.ground_cost.clear();
        self.ground_cost.resize(count, 255);
        for (i, &cell) in self.surface.iter().enumerate() {
            if (cell & FLAG_FINISHED_ROAD) != 0 {
                self.road_cost[i] = 0;
                self.ground_cost[i] = 0;
            } else if (cell & SURFACE_MASK) == SURFACE_GROUND {
                self.ground_cost[i] = 0;
            }
        }

        if count > self.dist.len() {
            self.dist.resize(count, 0);
            self.prev.resize(count, -1);
            self.seen.resize(count, 0);
            self.goal_mark.resize(count, 0);
        }
    }

    #[inline]
    pub fn width(&self) -> usize {
        self.width
    }

    #[inline]
    pub fn height(&self) -> usize {
        self.height
    }

    #[inline]
    pub fn surface_at(&self, idx: usize) -> u8 {
        self.surface.get(idx).copied().unwrap_or(SURFACE_WATER)
    }

    fn begin_search(&mut self) -> u32 {
        self.generation = self.generation.wrapping_add(1);
        if self.generation == 0 || self.generation == u32::MAX {
            self.seen.fill(0);
            self.goal_mark.fill(0);
            self.generation = 1;
        }
        self.generation
    }

    /// Bucketed Dijkstra matching `src/engine/pathfinding.ts::findTilePath`.
    /// `starts` and `goals` are tile indices (`y * width + x`).
    /// `max_cost < 0` represents an unbounded budget (`Infinity`).
    /// Returns tile indices from start to goal, inclusive.
    pub fn find_tile_path(
        &mut self,
        starts: &[u32],
        goals: &[u32],
        max_cost: i32,
        penalties: Option<&[u8]>,
    ) -> Option<Vec<u32>> {
        let width = self.width;
        let height = self.height;
        let tile_count = width.saturating_mul(height);
        if starts.is_empty() || goals.is_empty() || tile_count == 0 {
            return None;
        }
        let stamp = self.begin_search();
        let limit = if max_cost < 0 {
            i32::MAX
        } else {
            max_cost.saturating_mul(CLASSIC_UNIT)
        };

        for &g in goals {
            let idx = g as usize;
            if idx < tile_count {
                self.goal_mark[idx] = stamp;
            }
        }

        if self.buckets.is_empty() {
            self.buckets.push(Vec::new());
        } else {
            self.buckets[0].clear();
        }

        let mut max_bucket = 0usize;
        for &s in starts {
            let k = s as usize;
            if k >= tile_count {
                continue;
            }
            if self.seen[k] == stamp && self.dist[k] == 0 {
                continue;
            }
            self.seen[k] = stamp;
            self.dist[k] = 0;
            self.prev[k] = -1;
            self.buckets[0].push(k);
        }

        let w_i32 = width as i32;
        let h_i32 = height as i32;
        let mut d = 0usize;
        let mut found: Option<Vec<u32>> = None;
        while d <= max_bucket {
            let mut bi = 0usize;
            while bi < self.buckets[d].len() {
                let k = self.buckets[d][bi];
                bi += 1;
                if self.dist[k] != d as i32 {
                    continue;
                }
                if self.goal_mark[k] == stamp {
                    let mut path = Vec::new();
                    let mut c = k as i32;
                    while c >= 0 {
                        path.push(c as u32);
                        c = self.prev[c as usize];
                    }
                    path.reverse();
                    found = Some(path);
                    break;
                }
                if (d as i32) >= limit {
                    continue;
                }
                let x = (k % width) as i32;
                let y = (k / width) as i32;
                for (dx, dy) in DIRS {
                    let nx = x + dx;
                    let ny = y + dy;
                    if nx < 0 || ny < 0 || nx >= w_i32 || ny >= h_i32 {
                        continue;
                    }
                    let n = (ny as usize) * width + (nx as usize);
                    let kind = self.surface[n] & SURFACE_MASK;
                    let step = match kind {
                        SURFACE_STONE => PATH_COST_STONE,
                        SURFACE_DIRT => PATH_COST_DIRT,
                        SURFACE_GROUND => PATH_COST_GROUND,
                        SURFACE_BUILDING => {
                            if self.goal_mark[n] == stamp {
                                PATH_COST_DIRT
                            } else {
                                continue;
                            }
                        }
                        _ => continue,
                    };
                    let penalty = penalties.and_then(|p| p.get(n).copied()).unwrap_or(0) as i32;
                    let next = (d as i32).saturating_add(step).saturating_add(penalty);
                    if next > limit || (self.seen[n] == stamp && next >= self.dist[n]) {
                        continue;
                    }
                    self.seen[n] = stamp;
                    self.dist[n] = next;
                    self.prev[n] = k as i32;
                    let next_u = next as usize;
                    if next_u >= self.buckets.len() {
                        self.buckets.resize_with(next_u + 1, Vec::new);
                    }
                    self.buckets[next_u].push(n);
                    if next_u > max_bucket {
                        max_bucket = next_u;
                    }
                }
            }
            self.buckets[d].clear();
            if found.is_some() {
                for bucket in &mut self.buckets[d + 1..=max_bucket] {
                    bucket.clear();
                }
                return found;
            }
            d += 1;
        }
        None
    }

    /// Perimeter entrances for `FreightNetwork`, matching `getBuildingAccessTiles`
    /// followed by filtering against `cost[tile] === 0` (`off_road ? ground : road`).
    fn collect_freight_doors(&self, bx: i32, by: i32, fp: i32, off_road: bool, out: &mut Vec<u32>) {
        out.clear();
        if fp <= 0 {
            return;
        }
        let mut open = Vec::new();
        let w = self.width as i32;
        let h = self.height as i32;
        for dy in -1..=fp {
            let in_y = dy >= 0 && dy < fp;
            let ty = by + dy;
            if ty < 0 || ty >= h {
                continue;
            }
            for dx in -1..=fp {
                let in_x = dx >= 0 && dx < fp;
                if in_x == in_y {
                    continue;
                }
                let tx = bx + dx;
                if tx < 0 || tx >= w {
                    continue;
                }
                let idx = (ty as usize) * self.width + (tx as usize);
                let cell = self.surface[idx];
                if (cell & FLAG_FINISHED_ROAD) != 0 {
                    out.push(idx as u32);
                } else if off_road && (cell & SURFACE_MASK) == SURFACE_GROUND {
                    open.push(idx as u32);
                }
            }
        }
        out.extend_from_slice(&open);
    }

    /// Mirrors `src/engine/freight.ts::FreightNetwork::detour` bit-for-bit.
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
    ) -> Option<Vec<u32>> {
        if cart_path.is_empty() || self.width == 0 || self.height == 0 {
            return None;
        }
        let off_road = cart_path
            .iter()
            .any(|&idx| self.road_cost.get(idx as usize).copied().unwrap_or(255) == 255);

        let (sx, sy, sfp, gx, gy, gfp) = if outbound {
            (home_x, home_y, home_fp, target_x, target_y, target_fp)
        } else {
            (target_x, target_y, target_fp, home_x, home_y, home_fp)
        };

        let mut starts = Vec::new();
        let mut goals = Vec::new();
        self.collect_freight_doors(sx, sy, sfp, off_road, &mut starts);
        self.collect_freight_doors(gx, gy, gfp, off_road, &mut goals);
        if starts.is_empty() || goals.is_empty() {
            return None;
        }

        let mut touched = Vec::with_capacity(cart_path.len());
        let mut costs = if off_road {
            std::mem::take(&mut self.ground_cost)
        } else {
            std::mem::take(&mut self.road_cost)
        };

        for &n in cart_path {
            let idx = n as usize;
            if idx < costs.len() && costs[idx] != 255 {
                touched.push(idx);
                costs[idx] = if idx as i32 == blocked { 16 } else { 1 };
            }
        }

        let other: Vec<u32> = starts
            .iter()
            .copied()
            .filter(|&p| p as i32 != blocked)
            .collect();
        let search_starts = if other.is_empty() { &starts } else { &other };
        let budget = 72_i32.min((cart_path.len() as i32) * (if off_road { 4 } else { 2 }) + 4);

        let path = self.find_tile_path(search_starts, &goals, budget, Some(&costs));

        for idx in touched {
            costs[idx] = 0;
        }
        if off_road {
            self.ground_cost = costs;
        } else {
            self.road_cost = costs;
        }

        let path = path?;
        if path.len() < 2 || path.len() as i32 > budget {
            return None;
        }
        if path.len() == cart_path.len() && path == cart_path {
            return None;
        }
        Some(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_stone_over_dirt_over_ground() {
        // 5x3 open grass with a dirt road on y=1 and stone road on y=0.
        let mut surface = vec![SURFACE_GROUND; 15];
        for x in 0..5 {
            surface[x] = SURFACE_STONE | FLAG_FINISHED_ROAD;
            surface[5 + x] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
        }
        let mut grid = TileGrid::new(5, 3, &surface);
        // Start at (0, 1), goal at (4, 1): going up to stone costs 1+1+1+1+1+2 = 7,
        // straight dirt costs 2+2+2+2 = 8.
        let path = grid.find_tile_path(&[5], &[9], 72, None).unwrap();
        assert_eq!(path, vec![5, 0, 1, 2, 3, 4, 9]);
    }

    #[test]
    fn freight_detour_avoids_blocked_tile_on_road_loop() {
        // 4x3 loop of finished dirt roads on outer perimeter, building in center (1..=2, 1)
        let mut surface = vec![SURFACE_WATER; 12];
        for x in 0..4 {
            surface[x] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
            surface[8 + x] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
        }
        surface[4] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
        surface[7] = SURFACE_DIRT | FLAG_FINISHED_ROAD;
        surface[5] = SURFACE_BUILDING;
        surface[6] = SURFACE_BUILDING;

        let mut grid = TileGrid::new(4, 3, &surface);
        // Home at (1,1) 1x1, target at (2,1) 1x1, original route across top [1, 2]
        let detour = grid.freight_detour(1, 1, 1, 2, 1, 1, true, &[1, 2], 1);
        assert!(detour.is_some());
        let detour = detour.unwrap();
        assert!(!detour.contains(&1));
        assert!(detour.len() >= 2);
    }

    #[test]
    fn resizing_grid_never_collides_with_prior_search_stamps() {
        let small = vec![SURFACE_GROUND; 4 * 4];
        let mut grid = TileGrid::new(4, 4, &small);
        assert_eq!(
            grid.find_tile_path(&[0], &[3], 72, None),
            Some(vec![0, 1, 2, 3])
        );
        let large = vec![SURFACE_GROUND; 8 * 8];
        grid.update(8, 8, &large);
        assert_eq!(
            grid.find_tile_path(&[0], &[3], 72, None),
            Some(vec![0, 1, 2, 3])
        );
    }
}
