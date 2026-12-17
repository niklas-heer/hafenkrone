//! The original road-only replay and a separate building-based population.
mod district;
mod streets;
pub use district::{District, RATE, SLOTS};
use std::collections::{BTreeMap, VecDeque};

#[cfg(all(target_arch = "wasm32", not(feature = "game")))]
use wasm_bindgen::prelude::*;

pub const POPULATION: usize = 10_000;
pub const DAY: usize = 1440;
pub const SEED: u32 = 1492;
const VISIBLE: usize = 1000;
const FRAMES_PER_TICK: usize = 15;
const CAPTURE_TICKS: usize = 12;
const UNREACHABLE: u16 = u16::MAX;

// Mulberry32 and randomInt(state, 0, count - 1) from src/engine/rng.ts.
struct Random(u32);

impl Random {
    fn index(&mut self, count: usize) -> usize {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = (self.0 ^ (self.0 >> 15)).wrapping_mul(1 | self.0);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t));
        ((u64::from(t ^ (t >> 14)) * count as u64) >> 32) as usize
    }
}

struct Roads {
    points: Vec<(i16, i16)>,
    // One reverse breadth-first search per destination. Bounded to the lab fixture.
    next: Vec<Vec<u16>>,
    nearby: Vec<Vec<u16>>,
}

impl Roads {
    fn parse(input: &str) -> Result<Self, String> {
        let mut ids = BTreeMap::new();
        let mut points = Vec::new();
        for line in input.lines().filter(|s| !s.trim().is_empty()) {
            let mut numbers = line.split_whitespace().map(|s| s.parse::<u8>());
            let (Some(Ok(x)), Some(Ok(z)), None) = (numbers.next(), numbers.next(), numbers.next())
            else {
                return Err(format!("invalid city road: {line}"));
            };
            let tile = (i16::from(x), i16::from(z));
            if points.len() >= 2048 || ids.insert(tile, points.len() as u16).is_some() {
                return Err(format!(
                    "duplicate road or fixture exceeds 2048 roads: {line}"
                ));
            }
            points.push(tile);
        }
        let edges: Vec<Vec<_>> = points
            .iter()
            .map(|&(x, z)| {
                [(x + 1, z), (x, z + 1), (x - 1, z), (x, z - 1)]
                    .iter()
                    .filter_map(|p| ids.get(p).copied())
                    .collect()
            })
            .collect();
        let mut next = Vec::new();
        let mut nearby = Vec::new();
        for goal in 0..points.len() as u16 {
            let mut row = vec![UNREACHABLE; points.len()];
            row[goal as usize] = goal;
            let mut stops = Vec::new();
            let mut queue = VecDeque::from([(goal, 0)]);
            while let Some((at, distance)) = queue.pop_front() {
                for &id in &edges[at as usize] {
                    if row[id as usize] != UNREACHABLE {
                        continue;
                    }
                    row[id as usize] = at;
                    // Work and market each <= 24 steps from home, hence <= 48 apart.
                    if distance < 24 {
                        stops.push(id);
                    }
                    queue.push_back((id, distance + 1));
                }
            }
            next.push(row);
            nearby.push(stops);
        }
        Ok(Self {
            points,
            next,
            nearby,
        })
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Resident {
    stops: [u16; 3], // work, market, home
    shift: u16,
    speed: u8, // sixteenths of a tile per 250 ms tick
    lane: [i8; 2],
    at: u16,
    goal: u16,
    progress: u8,
}

impl Resident {
    fn position(&self, roads: &Roads) -> [f32; 2] {
        let (x, z) = roads.points[self.at as usize];
        let (nx, nz) = roads.points[roads.next[self.goal as usize][self.at as usize] as usize];
        let t = f32::from(self.progress) / 16.;
        [
            f32::from(x) + 0.5 + f32::from(self.lane[0]) / 64. + t * f32::from(nx - x),
            f32::from(z) + 0.5 + f32::from(self.lane[1]) / 64. + t * f32::from(nz - z),
        ]
    }
}

#[cfg_attr(all(target_arch = "wasm32", not(feature = "game")), wasm_bindgen)]
pub struct City {
    roads: Roads,
    people: Vec<Resident>,
    minute: u16,
    arrivals: u32,
}

#[cfg_attr(all(target_arch = "wasm32", not(feature = "game")), wasm_bindgen)]
impl City {
    #[cfg_attr(
        all(target_arch = "wasm32", not(feature = "game")),
        wasm_bindgen(constructor)
    )]
    pub fn new(input: &str) -> Result<Self, String> {
        let roads = Roads::parse(input)?;
        let homes: Vec<_> = (0..roads.points.len())
            .filter(|&i| roads.nearby[i].len() >= 2)
            .collect();
        if homes.is_empty() {
            return Err("need at least three connected road tiles".into());
        }
        let mut rng = Random(SEED);
        let mut people = Vec::with_capacity(POPULATION);
        for _ in 0..POPULATION {
            let home = homes[rng.index(homes.len())];
            let stops = &roads.nearby[home];
            let work = rng.index(stops.len());
            let market = (work + 1 + rng.index(stops.len() - 1)) % stops.len();
            people.push(Resident {
                stops: [stops[work], stops[market], home as u16],
                shift: rng.index(60) as u16,
                speed: 3 + rng.index(3) as u8,
                lane: [rng.index(25) as i8 - 12, rng.index(25) as i8 - 12],
                at: home as u16,
                goal: home as u16,
                progress: 0,
            });
        }
        Ok(Self {
            roads,
            people,
            minute: 0,
            arrivals: 0,
        })
    }

    pub fn road_count(&self) -> usize {
        self.roads.points.len()
    }
    pub fn arrivals(&self) -> u32 {
        self.arrivals
    }

    pub fn tick(&mut self) -> usize {
        let mut moving = 0;
        for p in &mut self.people {
            match self.minute.checked_sub(p.shift) {
                Some(360) => p.goal = p.stops[0],
                Some(780) => p.goal = p.stops[1],
                Some(1080) => p.goal = p.stops[2],
                _ => {}
            }
            if p.at == p.goal {
                continue;
            }
            moving += 1;
            p.progress += p.speed;
            if p.progress >= 16 {
                p.progress -= 16;
                p.at = self.roads.next[p.goal as usize][p.at as usize];
                if p.at == p.goal {
                    p.progress = 0;
                    self.arrivals += 1;
                }
            }
        }
        self.minute = (self.minute + 1) % DAY as u16;
        moving
    }

    // Packed in resident order so the browser can interpolate two ticks.
    // The game renderer centers tiles on integers.
    pub fn positions(&self) -> Vec<f32> {
        let mut out = Vec::with_capacity(2 * self.people.len());
        for p in &self.people {
            let [x, z] = p.position(&self.roads);
            out.extend_from_slice(&[x - 0.5, z - 0.5]);
        }
        out
    }

    // Follow the same 1,000 people throughout a three-second morning commute.
    pub fn capture(&mut self) -> Result<Vec<f32>, String> {
        if self.minute != 0 {
            return Err("start capture at midnight".into());
        }
        for _ in 0..400 {
            self.tick();
        }
        let mut ids = Vec::new();
        for (i, p) in self.people.iter().enumerate() {
            let mut at = p.at;
            let mut remaining = 0;
            while at != p.goal {
                at = self.roads.next[p.goal as usize][at as usize];
                remaining += 16;
            }
            if remaining >= usize::from(p.progress) + CAPTURE_TICKS * usize::from(p.speed) {
                ids.push(i);
                if ids.len() == VISIBLE {
                    break;
                }
            }
        }
        if ids.len() != VISIBLE {
            return Err("too few long commutes for capture".into());
        }
        let positions = |city: &City| {
            ids.iter()
                .map(|&i| city.people[i].position(&city.roads))
                .collect::<Vec<_>>()
        };
        let mut out = Vec::with_capacity(VISIBLE * CAPTURE_TICKS * FRAMES_PER_TICK * 4);
        let mut prev = positions(self);
        for _ in 0..CAPTURE_TICKS {
            self.tick();
            let next = positions(self);
            for f in 0..FRAMES_PER_TICK {
                let t = f as f32 / FRAMES_PER_TICK as f32;
                for (&[x, z], &[nx, nz]) in prev.iter().zip(&next) {
                    out.extend_from_slice(&[x + (nx - x) * t, 0., z + (nz - z) * t, 0.]);
                }
            }
            prev = next;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeded_draws_match_game() {
        let mut rng = Random(SEED);
        // src/engine/rng.ts randomInt(1492, 0, 9999), then advance nextState.
        assert_eq!(
            std::array::from_fn(|_| rng.index(10000)),
            [6267, 4530, 7826, 2925, 5544]
        );
    }

    #[test]
    fn parse_rejects_bad_roads() {
        for input in ["", "4 3\n4 3", "4 3 2", "1 1\n2 2\n3 3", "-1 2"] {
            assert!(City::new(input).is_err());
        }
    }

    #[test]
    fn follows_shortest_connected_route_around_gap() {
        let roads = Roads::parse("1 1\n1 2\n2 2\n3 2\n3 1\n6 1\n6 2").unwrap();
        let mut at = 0;
        for expected in [1, 2, 3, 4] {
            at = roads.next[4][at] as usize;
            assert_eq!(at, expected);
        }
        assert_eq!(roads.next[5][4], UNREACHABLE);
    }

    #[test]
    fn rush_hours_replay_and_everyone_returns_home() {
        let input = (0..60).map(|x| format!("{x} 3\n")).collect::<String>();
        let mut city = City::new(&input).unwrap();
        let initial = city.people.clone();
        let mut trace = Vec::new();
        for tick in 1..=DAY {
            let before = city.positions();
            trace.push(city.tick());
            let after = city.positions();
            let moved = before
                .chunks_exact(2)
                .zip(after.chunks_exact(2))
                .filter(|(a, b)| a != b)
                .count();
            assert_eq!(moved, *trace.last().unwrap());
            match tick {
                780 => assert!(city.people.iter().all(|p| p.at == p.stops[0])),
                1080 => assert!(city.people.iter().all(|p| p.at == p.stops[1])),
                _ => {}
            }
        }
        assert!(trace.iter().max().copied().unwrap() > VISIBLE);
        assert_eq!(city.arrivals(), 3 * POPULATION as u32);
        assert!(city.people == initial);
        let mut replay = City::new(&input).unwrap();
        for count in trace {
            assert_eq!(count, replay.tick());
        }
        assert!(replay.people == initial);
    }
}
