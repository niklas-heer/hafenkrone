//! An island has at most 256² tiles. Store one index per walkable tile and
//! reuse the search buffers. The old City replay's all-pairs table is separate.
use std::cmp::Reverse;
use std::collections::BinaryHeap;

pub(super) struct Streets {
    pub points: Vec<(i16, i16)>,
    edges: Vec<Vec<u16>>,
    cost: Vec<u32>,
    components: Vec<usize>,
    paved: Vec<usize>,
    // Search backwards from the destination. Break ties in discovery order
    // to preserve the original district's lane choices on equally short paths.
    pending: BinaryHeap<Reverse<(u32, usize, u16)>>,
    distance: Vec<u32>,
    visited: Vec<u16>,
    pub next: Vec<u16>,
}

fn components(edges: &[Vec<u16>], cost: &[u32], streets_only: bool) -> Vec<usize> {
    let mut group = vec![usize::MAX; edges.len()];
    let mut stack = Vec::new();
    for i in 0..edges.len() {
        if group[i] != usize::MAX || (streets_only && cost[i] != 1) {
            continue;
        }
        group[i] = i;
        stack.push(i);
        while let Some(tile) = stack.pop() {
            for &id in &edges[tile] {
                let j = id as usize;
                if group[j] == usize::MAX && (!streets_only || cost[j] == 1) {
                    group[j] = i;
                    stack.push(j);
                }
            }
        }
    }
    group
}

impl Streets {
    pub fn parse(input: &str) -> Result<Self, String> {
        let mut ids = vec![None; 256 * 256];
        let mut points = Vec::new();
        let mut cost = Vec::new();
        for line in input.lines().filter(|s| !s.trim().is_empty()) {
            let mut fields = line.split_whitespace();
            let (Some(x), Some(z)) = (
                fields.next().and_then(|v| v.parse::<u8>().ok()),
                fields.next().and_then(|v| v.parse::<u8>().ok()),
            ) else {
                return Err("invalid crossing".into());
            };
            let index = usize::from(z) * 256 + usize::from(x);
            if ids[index].is_some() {
                return Err("duplicate crossing".into());
            }
            cost.push(match (fields.next(), fields.next()) {
                (None, None) => 1,
                (Some("ground"), None) => 3,
                _ => return Err("invalid walking surface".into()),
            });
            ids[index] = Some(points.len() as u16);
            points.push((i16::from(x), i16::from(z)));
        }
        let edges: Vec<Vec<_>> = points
            .iter()
            .map(|&(x, z)| {
                [(x + 1, z), (x, z + 1), (x - 1, z), (x, z - 1)]
                    .into_iter()
                    .filter(|(x, z)| (0..256).contains(x) && (0..256).contains(z))
                    .filter_map(|(x, z)| ids[z as usize * 256 + x as usize])
                    .collect()
            })
            .collect();
        let n = points.len();
        Ok(Self {
            points,
            components: components(&edges, &cost, false),
            paved: components(&edges, &cost, true),
            edges,
            cost,
            pending: BinaryHeap::new(),
            distance: vec![u32::MAX; n],
            visited: Vec::new(),
            next: vec![0; n],
        })
    }

    pub fn connected(&self, a: u16, b: u16) -> bool {
        self.components[a as usize] == self.components[b as usize]
    }

    pub fn route(&mut self, from: u16, goal: u16) {
        let street = self.paved[from as usize];
        let streets_only = street != usize::MAX && street == self.paved[goal as usize];
        for id in self.visited.drain(..) {
            self.distance[id as usize] = u32::MAX;
        }
        self.pending.clear();
        self.visited.push(goal);
        self.distance[goal as usize] = 0;
        self.pending.push(Reverse((0, 0, goal)));
        while let Some(Reverse((d, _, id))) = self.pending.pop() {
            if id == from {
                return;
            }
            let tile = id as usize;
            if d > self.distance[tile] {
                continue;
            }
            for &neighbor in &self.edges[tile] {
                let n = neighbor as usize;
                let distance = d + self.cost[n];
                if (streets_only && self.cost[n] != 1) || distance >= self.distance[n] {
                    continue;
                }
                self.distance[n] = distance;
                self.next[n] = id;
                self.visited.push(neighbor);
                self.pending
                    .push(Reverse((distance, self.visited.len(), neighbor)));
            }
        }
        unreachable!("door selection checks connectivity before booking");
    }
}
