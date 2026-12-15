//! Plan a repeating day on a snapshot of the island. People wait inside
//! buildings until the lanes are clear, including the turns at intersections.
use super::{DAY, Random, Roads, SEED, UNREACHABLE};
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

fn places(input: &str, count: usize) -> Result<[Vec<Place>; 3], String> {
    let mut groups = [vec![], vec![], vec![]];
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
            || kind > 2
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

// Each tile contains a 4x4 grid. The four central cells form a one-way
// ring. Opposite directions use different lanes, even on a single road.
const CORNERS: [u16; 4] = [9, 10, 6, 5];
const DELTA: [i16; 4] = [1, -4, -1, 4];

fn entry(d: Door) -> u16 {
    (16 * d.tile + CORNERS[d.heading])
        .checked_add_signed(-DELTA[d.heading])
        .unwrap()
}

fn path(roads: &Roads, from: Door, to: Door) -> Vec<u16> {
    let mut steps = vec![entry(from)];
    let mut tile = from.tile;
    let mut corner = from.heading;
    loop {
        steps.push(tile * 16 + CORNERS[corner]);
        let next = roads.next[to.tile as usize][tile as usize];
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
            corner = (corner + 1) % 4;
            steps.push(tile * 16 + CORNERS[corner]);
        }
        steps.push(
            (tile * 16 + CORNERS[corner])
                .checked_add_signed(DELTA[heading])
                .unwrap(),
        );
        if tile == to.tile {
            break;
        }
        steps.push(entry(Door {
            tile: next,
            heading,
        }));
        corner = heading;
        tile = next;
    }
    steps
}

// Allocate a whole trip before anyone leaves the building. A half-minute
// gap on each side keeps interpolated bodies apart when someone turns.
struct Lanes(Vec<[u64; SLOTS.div_ceil(64)]>);

impl Lanes {
    fn book(&mut self, route: &[u16], earliest: usize, end: usize) -> Option<usize> {
        let last = end.checked_sub(route.len())?;
        let start = (earliest..=last).find(|t| {
            route.iter().enumerate().all(|(i, &cell)| {
                let at = t + i;
                self.0[cell as usize][at / 64] & (1 << (at % 64)) == 0
            })
        })?;
        for (i, &cell) in route.iter().enumerate() {
            for at in start + i - 1..=start + i + 1 {
                self.0[cell as usize][at / 64] |= 1 << (at % 64);
            }
        }
        Some(start)
    }
}

#[derive(Clone, Copy)]
struct Step {
    id: u16,
    from: u16,
    to: u16,
}

struct Person {
    home: u32,
    job: u32,
    market: u32,
    doors: [Door; 3],
    // Leave home, arrive at work, leave work, arrive at market, leave market, arrive home.
    times: [usize; 6],
    item: u32,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct District {
    roads: Vec<(i16, i16)>,
    people: Vec<Person>,
    frames: Vec<Vec<Step>>,
    waiting: usize,
    unserved: usize,
}

fn distance(roads: &Roads, a: Door, b: Door) -> usize {
    let (x, z) = roads.points[a.tile as usize];
    let (u, v) = roads.points[b.tile as usize];
    usize::from(x.abs_diff(u) + z.abs_diff(v))
}

// Prefer nearby employers and shops, spreading demand across their doors.
fn choose(roads: &Roads, list: &[Place], home: Door, work: Option<Door>) -> Option<(usize, Door)> {
    let limit = if work.is_some() { 480 } else { 96 };
    list.iter()
        .enumerate()
        .filter(|(_, p)| p.assigned < limit)
        .filter_map(|(i, p)| {
            let n = p.doors.len();
            (0..n)
                .map(|j| p.doors[(p.assigned + j) % n])
                .find(|d| roads.next[d.tile as usize][home.tile as usize] != UNREACHABLE)
                .map(|d| (i, d))
        })
        .min_by_key(|(i, d)| {
            distance(roads, home, *d)
                + work.map_or(0, |w| distance(roads, w, *d))
                + list[*i].assigned * 4 / limit
        })
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl District {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(
        streets: &str,
        buildings: &str,
        mut bread: u32,
        mut fish: u32,
    ) -> Result<Self, String> {
        let roads = Roads::parse(streets)?;
        let [homes, mut jobs, mut shops] = places(buildings, roads.points.len())?;
        let population: usize = homes.iter().map(|p| p.residents).sum();
        if population > u16::MAX as usize {
            return Err("too many residents".into());
        }
        let mut people = Vec::with_capacity(population);
        let mut rng = Random(SEED);
        for home in homes {
            for i in 0..home.residents {
                if home.doors.is_empty() {
                    continue;
                }
                let Some((h, j, w, k, m)) = (0..home.doors.len()).find_map(|offset| {
                    let h = home.doors[(i + offset) % home.doors.len()];
                    let (j, w) = choose(&roads, &jobs, h, None)?;
                    let (k, m) = choose(&roads, &shops, h, Some(w))?;
                    Some((h, j, w, k, m))
                }) else {
                    continue;
                };
                jobs[j].assigned += 1;
                shops[k].assigned += 1;
                let shift = rng.index(300 * RATE);
                people.push(Person {
                    home: home.id,
                    job: jobs[j].id,
                    market: shops[k].id,
                    doors: [h, w, m],
                    times: [360 * RATE + shift, 0, 760 * RATE + shift, 0, 0, 0],
                    item: 0,
                });
            }
        }
        let mut lanes = Lanes(vec![[0; SLOTS.div_ceil(64)]; 16 * roads.points.len()]);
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
                let route = path(&roads, p.doors[leg], p.doors[(leg + 1) % 3]);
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
                    p.times[4] = end + (8 + rng.index(20)) * RATE;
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
            order = (0..people.len()).collect();
        }
        for (i, t) in waits.into_iter().enumerate() {
            if served[i] {
                waiting += t;
            }
        }
        // Each person earns one shopping token on completing a shift. Spend
        // it in arrival order, with a fallback if the preferred food ran out.
        order.sort_unstable_by_key(|&i| (people[i].times[3], i));
        for i in order {
            people[i].item = if bread > 0 && (i % 2 == 0 || fish == 0) {
                bread -= 1;
                1
            } else if fish > 0 {
                fish -= 1;
                2
            } else {
                0
            };
        }
        Ok(Self {
            roads: roads.points,
            unserved: population - people.len(),
            people,
            frames,
            waiting,
        })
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
        let mut out = vec![p.home, p.job, p.market, p.item];
        out.extend(p.times.map(|t| t as u32));
        out
    }
    pub fn frame(&self, slot: usize) -> Vec<f32> {
        let steps = &self.frames[slot % SLOTS];
        let mut out = Vec::with_capacity(steps.len() * 5);
        for step in steps {
            out.push(f32::from(step.id));
            for cell in [step.from, step.to] {
                let (x, z) = self.roads[usize::from(cell / 16)];
                out.push(f32::from(x) + f32::from(cell % 4) * 0.25 - 0.375);
                out.push(f32::from(z) + f32::from(cell % 16 / 4) * 0.25 - 0.375);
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
    fn stock_lasts_until_the_first_two_customers_pay() {
        let city = District::new(STREET, PLACES, 0, 2).unwrap();
        assert_eq!(city.assigned(), 8);
        let mut people = city.people;
        people.sort_by_key(|p| p.times[3]);
        assert_eq!(
            people.iter().map(|p| p.item).collect::<Vec<_>>(),
            [2, 2, 0, 0, 0, 0, 0, 0]
        );
        for p in people {
            assert!(p.times.windows(2).all(|pair| pair[0] < pair[1]));
        }
    }

    #[test]
    fn missing_work_and_isolated_markets_leave_people_home() {
        for places in ["1 0 8 3\n3 2 0 11", PLACES] {
            let city = District::new("4 5\n5 5\n8 5", places, 8, 8).unwrap();
            assert_eq!(city.unserved(), 8);
            assert!(city.frames.iter().all(Vec::is_empty));
        }
        assert!(District::new(STREET, "1 0 1 12", 1, 1).is_err());
    }

    #[test]
    fn crossings_and_swaps_require_a_gap_even_at_word_boundaries() {
        let mut lanes = Lanes(vec![[0; SLOTS.div_ceil(64)]; 16]);
        assert_eq!(lanes.book(&[5, 6, 10], 63, 80), Some(63));
        assert_eq!(lanes.book(&[2, 6, 7], 63, 80), Some(65));
        assert_eq!(lanes.book(&[6, 5], 63, 80), Some(68));
        assert_eq!(lanes.book(&[5, 6], 63, 65), None);
    }
}
