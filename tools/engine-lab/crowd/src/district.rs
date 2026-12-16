//! Plan a repeating day on a snapshot of the island. People wait inside
//! buildings until the lanes are clear, including the turns at intersections.
use super::{DAY, Random, SEED, streets::Streets};
pub const RATE: usize = 2;
pub const SLOTS: usize = DAY * RATE;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy)]
struct Door {
    tile: u16,
    heading: usize,
}

struct Place {
    id: u32,
    residents: usize,
    doors: Vec<Door>,
    assigned: usize,
}

fn places(input: &str, count: usize) -> Result<[Vec<Place>; 4], String> {
    let mut groups = [vec![], vec![], vec![], vec![]];
    let mut ids = std::collections::BTreeSet::new();
    for line in input.lines() {
        let data = line
            .split_whitespace()
            .map(str::parse::<u32>)
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "invalid building")?;
        let &[id, kind, residents, ref exits @ ..] = data.as_slice() else {
            return Err("missing building fields".into());
        };
        if !ids.insert(id)
            || id == 0
            || kind > 3
            || residents > 24
            || exits.iter().any(|d| *d as usize >= count * 4)
        {
            return Err("invalid building or entrance".into());
        }
        let doors = exits
            .iter()
            .map(|&d| Door {
                tile: (d / 4) as u16,
                heading: (d % 4) as usize,
            })
            .collect();
        groups[kind as usize].push(Place {
            id,
            residents: residents as usize,
            doors,
            assigned: 0,
        });
    }
    Ok(groups)
}

// Walk the perimeter of each 4x4 road tile. The two middle rows and
// columns form the cart lane. Walkers only traverse it at the ends of
// the block, where turns and door access require a crossing.
const CORNERS: [u32; 4] = [12, 15, 3, 0];
const DELTA: [i32; 4] = [1, -4, -1, 4];

fn path(roads: &mut Streets, from: Door, to: Door) -> Vec<u32> {
    roads.route(from.tile, to.tile);
    let mut steps = Vec::new();
    let mut tile = from.tile;
    let mut corner = from.heading;
    loop {
        steps.push(u32::from(tile) * 16 + CORNERS[corner]);
        let next = roads.next[tile as usize];
        let heading = if tile == to.tile {
            (to.heading + 2) % 4
        } else {
            let (x, z) = roads.points[tile as usize];
            let (nx, nz) = roads.points[next as usize];
            match (nx - x, nz - z) {
                (1, 0) => 0,
                (0, -1) => 1,
                (-1, 0) => 2,
                _ => 3,
            }
        };
        while corner != (heading + 1) % 4 {
            let start = u32::from(tile) * 16 + CORNERS[corner];
            for i in 1..=3 {
                steps.push(start.checked_add_signed(i * DELTA[corner]).unwrap());
            }
            corner = (corner + 1) % 4;
        }
        if tile == to.tile {
            // Adjacent doors can meet at a single corner. Step along the
            // destination frontage so even this walk has a nonzero duration.
            if steps.len() == 1 {
                steps.push(steps[0].checked_add_signed(DELTA[corner]).unwrap());
            }
            break;
        }
        corner = heading;
        tile = next;
    }
    steps
}

// Allocate a whole trip before anyone leaves the building. A half-minute
// gap on each side keeps interpolated bodies apart when someone turns.
// Ground is also walkable. Allocate reservations only for cells people
// actually use, not the full map multiplied by all half-minutes in a day.
struct Lanes(Vec<Option<Box<[u64; SLOTS.div_ceil(64)]>>>);

impl Lanes {
    fn book(&mut self, route: &[u32], earliest: usize, end: usize) -> Option<usize> {
        let last = end.checked_sub(route.len())?;
        let start = (earliest..=last).find(|t| {
            route.iter().enumerate().all(|(i, &cell)| {
                let at = t + i;
                self.0[cell as usize]
                    .as_ref()
                    .is_none_or(|bits| bits[at / 64] & (1 << (at % 64)) == 0)
            })
        })?;
        for (i, &cell) in route.iter().enumerate() {
            let bits =
                self.0[cell as usize].get_or_insert_with(|| Box::new([0; SLOTS.div_ceil(64)]));
            for at in start + i - 1..=start + i + 1 {
                bits[at / 64] |= 1 << (at % 64);
            }
        }
        Some(start)
    }
}

#[derive(Clone, Copy)]
struct Step {
    id: u16,
    from: u32,
    to: u32,
}

struct Person {
    home: u32,
    job: u32,
    market: u32,
    doors: [Door; 3],
    // Leave home, arrive at work, leave work, arrive at market, leave market, arrive home.
    times: [usize; 6],
    // Stable across job changes and omissions of unreachable households.
    resident: u32,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct District {
    roads: Vec<(i16, i16)>,
    people: Vec<Person>,
    frames: Vec<Vec<Step>>,
    waiting: usize,
    unserved: usize,
}

fn distance(roads: &Streets, a: Door, b: Door) -> usize {
    let (x, z) = roads.points[a.tile as usize];
    let (u, v) = roads.points[b.tile as usize];
    usize::from(x.abs_diff(u) + z.abs_diff(v))
}

// Prefer nearby employers and shops, spreading demand across their doors.
fn choose(
    roads: &Streets,
    list: &[Place],
    home: Door,
    work: Option<Door>,
) -> Option<(usize, Door)> {
    let limit = if work.is_some() { 480 } else { 96 };
    list.iter()
        .enumerate()
        .filter(|(_, p)| p.assigned < limit)
        .filter_map(|(i, p)| {
            let n = p.doors.len();
            (0..n)
                .map(|j| p.doors[(p.assigned + j) % n])
                .find(|d| roads.connected(d.tile, home.tile))
                .map(|d| (i, d))
        })
        .min_by_key(|(i, d)| {
            distance(roads, home, *d)
                + work.map_or(0, |w| distance(roads, w, *d))
                + list[*i].assigned * 4 / limit
        })
}

impl District {
    fn build(streets: &str, buildings: &str, draws: Option<&[u32]>) -> Result<Self, String> {
        let mut roads = Streets::parse(streets)?;
        // The lab trace covers complete trips. The game also permits a
        // standalone errand or commute and shopping at the trading post.
        let partial = draws.is_some();
        let [homes, mut jobs, mut shops, mut depots] = places(buildings, roads.points.len())?;
        let population: usize = homes.iter().map(|p| p.residents).sum();
        if population > u16::MAX as usize {
            return Err("too many residents".into());
        }
        if draws.is_some_and(|d| d.len() != 2 * population) {
            return Err("expected two seeded draws per resident".into());
        }
        let mut people = Vec::with_capacity(population);
        let mut rng = Random(SEED);
        let mut draw = 0;
        let mut index = |count: usize| {
            if let Some(values) = draws {
                let v = ((u64::from(values[draw]) * count as u64) >> 32) as usize;
                draw += 1;
                v
            } else {
                rng.index(count)
            }
        };
        for home in homes {
            for i in 0..home.residents {
                let mut choice = None;
                for offset in 0..home.doors.len() {
                    let h = home.doors[(i + offset) % home.doors.len()];
                    let job = choose(&roads, &jobs, h, None);
                    let w = job.map_or(h, |(_, door)| door);
                    let shop = choose(&roads, &shops, h, Some(w))
                        .map(|(k, d)| (false, k, d))
                        .or_else(|| choose(&roads, &depots, h, Some(w)).map(|(k, d)| (true, k, d)));
                    if job.is_some() && shop.is_some() {
                        choice = Some((h, job, shop));
                        break;
                    }
                    if partial && choice.is_none() && (job.is_some() || shop.is_some()) {
                        choice = Some((h, job, shop));
                    }
                }
                let Some((h, job, shop)) = choice else {
                    continue;
                };
                let (job, w) = job.map_or((home.id, h), |(j, door)| {
                    jobs[j].assigned += 1;
                    (jobs[j].id, door)
                });
                let (market, m) = shop.map_or((home.id, h), |(depot, k, door)| {
                    let place = if depot { &mut depots[k] } else { &mut shops[k] };
                    place.assigned += 1;
                    (place.id, door)
                });
                let shift = index(300 * RATE);
                people.push(Person {
                    home: home.id,
                    job,
                    market,
                    doors: [h, w, m],
                    times: [360 * RATE + shift, 0, 760 * RATE + shift, 0, 0, 0],
                    resident: i as u32,
                });
            }
        }
        let mut lanes = Lanes(vec![None; 16 * roads.points.len()]);
        let mut frames = vec![Vec::new(); SLOTS];
        let mut waits = vec![0; people.len()];
        let mut served = vec![true; people.len()];
        let mut order: Vec<_> = (0..people.len()).collect();
        for leg in 0..3 {
            order.sort_unstable_by_key(|&i| (people[i].times[leg * 2], i));
            for &i in &order {
                if !served[i] {
                    continue;
                }
                let p = &mut people[i];
                if (leg == 0 && p.job == p.home) || (leg == 2 && p.market == p.home) {
                    continue;
                }
                let route = path(&mut roads, p.doors[leg], p.doors[(leg + 1) % 3]);
                let earliest = p.times[leg * 2];
                let Some(start) = lanes.book(&route, earliest, [900, 1290, 1439][leg] * RATE)
                else {
                    // A saturated crossing should not shut down the whole town.
                    served[i] = false;
                    continue;
                };
                waits[i] += start - earliest;
                let end = start + route.len() - 1;
                p.times[leg * 2] = start;
                p.times[leg * 2 + 1] = end;
                if leg == 0 {
                    p.times[2] = p.times[2].max(end + 120 * RATE);
                }
                if leg == 1 {
                    if p.job == p.home {
                        p.times[0] = start;
                        p.times[1] = start;
                    }
                    if p.market == p.home {
                        p.times[4] = end;
                        p.times[5] = end;
                    } else {
                        p.times[4] = end + (8 + index(20)) * RATE;
                    }
                }
                for (j, pair) in route.windows(2).enumerate() {
                    frames[start + j].push(Step {
                        id: i as u16,
                        from: pair[0],
                        to: pair[1],
                    });
                }
            }
        }
        // Omit incomplete itineraries, including any earlier outdoor segments.
        // Leave their booked time clear for this day rather than retiming others.
        let mut waiting = 0;
        if served.contains(&false) {
            let mut ids = vec![0; people.len()];
            let mut index = 0;
            people = people
                .into_iter()
                .enumerate()
                .filter_map(|(i, p)| {
                    if !served[i] {
                        return None;
                    }
                    ids[i] = index;
                    index += 1;
                    Some(p)
                })
                .collect();
            for frame in &mut frames {
                frame.retain_mut(|step| {
                    let i = usize::from(step.id);
                    step.id = ids[i];
                    served[i]
                });
            }
        }
        for (i, t) in waits.into_iter().enumerate() {
            if served[i] {
                waiting += t;
            }
        }
        Ok(Self {
            roads: roads.points,
            unserved: population - people.len(),
            people,
            frames,
            waiting,
        })
    }
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl District {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(streets: &str, buildings: &str) -> Result<Self, String> {
        Self::build(streets, buildings, None)
    }

    pub fn plan(streets: &str, buildings: &str, draws: &[u32]) -> Result<Self, String> {
        Self::build(streets, buildings, Some(draws))
    }
    pub fn assigned(&self) -> usize {
        self.people.len()
    }
    pub fn unserved(&self) -> usize {
        self.unserved
    }
    pub fn wait_slots(&self) -> usize {
        self.waiting
    }
    pub fn routine(&self, id: usize) -> Vec<u32> {
        let Some(p) = self.people.get(id) else {
            return vec![];
        };
        let mut out = vec![p.home, p.job, p.market, p.resident];
        out.extend(p.times.map(|t| t as u32));
        out
    }
    pub fn frame(&self, slot: usize) -> Vec<f32> {
        let steps = &self.frames[slot % SLOTS];
        let mut out = Vec::with_capacity(steps.len() * 5);
        for step in steps {
            out.push(f32::from(step.id));
            for cell in [step.from, step.to] {
                let (x, z) = self.roads[(cell / 16) as usize];
                out.push(f32::from(x) + (cell % 4) as f32 * 0.25 - 0.375);
                out.push(f32::from(z) + (cell % 16 / 4) as f32 * 0.25 - 0.375);
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const STREET: &str = "4 5\n5 5\n6 5";
    const PLACES: &str = "1 0 8 3\n2 1 0 7\n3 2 0 11";
    #[test]
    fn schedules_each_occupant_once_in_household_order() {
        let city = District::new(STREET, PLACES).unwrap();
        assert_eq!(city.assigned(), 8);
        for (i, p) in city.people.iter().enumerate() {
            assert_eq!(p.resident, i as u32);
            assert!(p.times.windows(2).all(|pair| pair[0] < pair[1]));
        }
    }

    #[test]
    fn missing_work_and_isolated_markets_leave_people_home() {
        for places in ["1 0 8 3\n3 2 0 11", PLACES] {
            let city = District::new("4 5\n5 5\n8 5", places).unwrap();
            assert_eq!(city.unserved(), 8);
            assert!(city.frames.iter().all(Vec::is_empty));
        }
        assert!(District::new(STREET, "1 0 1 12").is_err());
    }

    #[test]
    fn large_maps_keep_coordinates_and_route_around_water() {
        let map = (0..256)
            .flat_map(|x| (0..32).map(move |z| format!("{x} {z} ground\n")))
            .collect::<String>();
        // The last tile and a high lane cell both exceed the old fixture limits.
        let city = District::plan(&map, "1 0 1 32767\n2 1 0 32763\n3 2 0 32759", &[0, 0]).unwrap();
        assert_eq!(city.assigned(), 1);
        let point = city.frame(360 * RATE);
        assert_eq!(point[1].round(), 255.0);
        assert_eq!(point[2].round(), 31.0);
        // No wrapping across the island's east edge, even on a full-width map.
        let isolated = District::plan("255 0\n0 1", "1 0 1 0\n2 1 0 4", &[0, 0]).unwrap();
        assert_eq!(isolated.unserved(), 1);
    }

    #[test]
    fn prefers_streets_but_can_walk_between_disconnected_roads() {
        let mut map =
            Streets::parse("1 1\n1 2\n2 2\n3 2\n3 1\n2 1 ground\n4 1 ground\n5 1").unwrap();
        map.route(0, 4);
        assert_eq!(map.next[0], 1);
        map.route(4, 7);
        assert_eq!(map.next[4], 6);
        assert_eq!(map.next[6], 7);
    }

    #[test]
    fn standalone_work_and_shopping_have_no_phantom_legs() {
        let draws = [0; 16];
        let walk = District::plan(STREET, "1 0 8 3\n2 1 0 7", &draws).unwrap();
        let shop = District::plan(STREET, "1 0 8 3\n3 3 0 11", &draws).unwrap();
        assert_eq!(walk.assigned(), 8);
        assert_eq!(shop.assigned(), 8);
        for p in &walk.people {
            assert_eq!(p.market, p.home);
            assert_eq!(p.times[3..], [p.times[3]; 3]);
        }
        for p in &shop.people {
            assert_eq!(p.job, p.home);
            assert_eq!(p.times[..3], [p.times[0]; 3]);
        }
        assert!(District::plan(STREET, PLACES, &[0; 15]).is_err());
    }

    #[test]
    fn crossings_and_swaps_require_a_gap_even_at_word_boundaries() {
        let mut lanes = Lanes(vec![None; 16]);
        assert_eq!(lanes.book(&[5, 6, 10], 63, 80), Some(63));
        assert_eq!(lanes.book(&[2, 6, 7], 63, 80), Some(65));
        assert_eq!(lanes.book(&[6, 5], 63, 80), Some(68));
        assert_eq!(lanes.book(&[5, 6], 63, 65), None);
    }
}
