//! Deterministic economy summary and prosperity aggregation.
//!
//! Mirrors `computeEconomySummary`, `prosperityDetail`, `getStorageCapacity`,
//! `operatingCosts`, and `householdShare` from `src/engine/` bit-for-bit.

const BASE_STORAGE_CAPACITY: i32 = 60;
const DEPOTS_STORAGE_BONUS: i32 = 30;
const MARKETS_TAX_REVENUE: f64 = 1.15;

const TAVERN_BONUS_BASE: f64 = 0.05;
const TAVERN_BONUS_PER_TIER: f64 = 0.05;
const GUILDHALL_BONUS_PER_TIER: f64 = 0.08;
const TAVERN_RADIUS: f64 = 13.0;
const GUILDHALL_RADIUS: f64 = 18.0;

// Building kind codes passed in packed building records (stride 7):
// `[kind, x, y, residents, tier, upkeep, storage_bonus_and_flags]`
// Actually stride 8 is crystal clear and directly matches JS fields:
// `[kind, x, y, residents, tier, upkeep, storage_bonus, flags]`
// kind: 0 = other, 1 = house, 2 = tavern, 3 = guildhall, 4 = kontor
// flags: bit 0 = finished (>=100), bit 1 = paused, bit 2 = on_fire, bit 3 = sick
pub const BUILDING_STRIDE: usize = 8;
pub const KIND_HOUSE: i32 = 1;
pub const KIND_TAVERN: i32 = 2;
pub const KIND_GUILDHALL: i32 = 3;
pub const KIND_KONTOR: i32 = 4;

pub const FLAG_FINISHED: i32 = 1 << 0;
pub const FLAG_PAUSED: i32 = 1 << 1;
pub const FLAG_ON_FIRE: i32 = 1 << 2;
pub const FLAG_SICK: i32 = 1 << 3;

/// JS `Math.round(x)`: rounds half toward +Infinity (not away from zero).
#[inline]
fn js_round(x: f64) -> i32 {
    (x + 0.5).floor() as i32
}

#[inline]
fn tax_per_resident(tier: i32) -> f64 {
    match tier {
        1 => 0.9,
        2 => 1.45,
        3 => 2.2,
        _ => 0.0,
    }
}

#[inline]
fn tax_multiplier(tax_level: u32) -> f64 {
    match tax_level {
        0 => 0.75, // low
        2 => 1.35, // high
        _ => 1.0,  // normal
    }
}

/// mode: 0 = none (legacy), 1 = cozy, 2 = classic, 3 = challenge
#[inline]
fn operating_costs(mode: u32, cost: i32) -> i32 {
    let mult = match mode {
        1 => 0.7,
        2 => 1.0,
        3 => 1.2,
        _ => return cost,
    };
    js_round(f64::from(cost) * mult)
}

#[inline]
fn household_share(mode: u32, balance: i32) -> i32 {
    if mode == 0 {
        let excess = f64::from((balance - 50).max(0));
        return (excess * 0.9).floor() as i32;
    }
    if balance <= 0 {
        return 0;
    }
    let (limit, growth_mult) = match mode {
        1 => (64.0_f64, 1.0_f64),
        2 => (34.0_f64, 0.65_f64),
        _ => (23.0_f64, 0.47_f64),
    };
    let bal = f64::from(balance);
    let growth = (bal - 90.0).max(0.0).sqrt() * growth_mult;
    balance - js_round((bal * limit) / (limit + bal) + growth)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ProsperityResult {
    pub tavern_houses: i32,
    pub guildhall_houses: i32,
    pub bonus: i32,
    pub served_houses: i32,
    pub served_residents: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EconomyResult {
    pub tax_income_per_cycle: i32,
    pub upkeep_per_cycle: i32,
    pub prosperity_per_cycle: i32,
    pub resident_share: i32,
    pub net_per_cycle: i32,
    pub pop_tier_1: i32,
    pub pop_tier_2: i32,
    pub pop_tier_3: i32,
    pub total_population: i32,
    pub storage_capacity: i32,
    pub prosperity: ProsperityResult,
}

struct Provider {
    cx: f64,
    cy: f64,
    radius: f64,
    is_tavern: bool,
}

pub fn compute_prosperity(buildings: &[i32], has_bread: bool, has_cider: bool) -> ProsperityResult {
    let mut providers = Vec::new();
    for chunk in buildings.chunks_exact(BUILDING_STRIDE) {
        let kind = chunk[0];
        let flags = chunk[7];
        let active = (flags & FLAG_FINISHED) != 0
            && (flags & FLAG_ON_FIRE) == 0
            && (flags & FLAG_PAUSED) == 0;
        if !active {
            continue;
        }
        if kind == KIND_TAVERN {
            providers.push(Provider {
                cx: f64::from(chunk[1]) + 0.5,
                cy: f64::from(chunk[2]) + 0.5,
                radius: TAVERN_RADIUS,
                is_tavern: true,
            });
        } else if kind == KIND_GUILDHALL {
            providers.push(Provider {
                cx: f64::from(chunk[1]) + 1.0,
                cy: f64::from(chunk[2]) + 1.0,
                radius: GUILDHALL_RADIUS,
                is_tavern: false,
            });
        }
    }

    if providers.is_empty() {
        return ProsperityResult {
            tavern_houses: 0,
            guildhall_houses: 0,
            bonus: 0,
            served_houses: 0,
            served_residents: 0,
        };
    }

    let goods_served = f64::from(i32::from(has_bread) + i32::from(has_cider));
    let mut tavern_houses = 0;
    let mut guildhall_houses = 0;
    let mut served_houses = 0;
    let mut served_residents = 0;
    let mut bonus = 0.0_f64;

    for chunk in buildings.chunks_exact(BUILDING_STRIDE) {
        let kind = chunk[0];
        let flags = chunk[7];
        if kind != KIND_HOUSE || (flags & FLAG_FINISHED) == 0 || (flags & FLAG_ON_FIRE) != 0 {
            continue;
        }
        let hx = f64::from(chunk[1]) + 0.5;
        let hy = f64::from(chunk[2]) + 0.5;
        let mut tavern = false;
        let mut guildhall = false;
        for p in &providers {
            if (p.cx - hx).hypot(p.cy - hy) > p.radius {
                continue;
            }
            if p.is_tavern {
                tavern = true;
            } else {
                guildhall = true;
            }
        }
        if !tavern && !guildhall {
            continue;
        }
        if tavern {
            tavern_houses += 1;
        }
        if guildhall {
            guildhall_houses += 1;
        }
        served_houses += 1;
        let residents = chunk[3];
        let tier = chunk[4];
        served_residents += residents;
        let rate = (if tavern {
            TAVERN_BONUS_BASE + TAVERN_BONUS_PER_TIER * f64::from(tier)
        } else {
            0.0
        }) + (if guildhall {
            GUILDHALL_BONUS_PER_TIER * f64::from(tier)
        } else {
            0.0
        });
        bonus += f64::from(residents) * rate * goods_served;
    }

    ProsperityResult {
        tavern_houses,
        guildhall_houses,
        bonus: js_round(bonus),
        served_houses,
        served_residents,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn compute_economy(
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
) -> EconomyResult {
    let mut pop = [0_i32; 4];
    let mut tax_income = 0.0_f64;
    let mut raw_upkeep = 0_i32;
    let mut storage = BASE_STORAGE_CAPACITY
        + if has_depots_discovery {
            DEPOTS_STORAGE_BONUS
        } else {
            0
        }
        + if has_island_honor { 50 } else { 0 }
        + neighborhood_storage;

    let tax_mult = tax_multiplier(tax_level);

    for chunk in buildings.chunks_exact(BUILDING_STRIDE) {
        let kind = chunk[0];
        let flags = chunk[7];
        if (flags & FLAG_FINISHED) == 0 {
            continue;
        }
        if (flags & FLAG_PAUSED) == 0 {
            raw_upkeep += chunk[5];
        }
        if kind != KIND_KONTOR {
            storage += chunk[6];
        }
        if kind == KIND_HOUSE && (flags & FLAG_ON_FIRE) == 0 {
            let residents = chunk[3];
            let tier = chunk[4];
            if (1..=3).contains(&tier) {
                pop[tier as usize] += residents;
            }
            let sick_factor = if (flags & FLAG_SICK) != 0 { 0.5 } else { 1.0 };
            tax_income += f64::from(residents) * tax_per_resident(tier) * tax_mult * sick_factor;
        }
    }

    let total_population = pop[1] + pop[2] + pop[3];
    let tax_scaled = if has_markets_discovery {
        tax_income * MARKETS_TAX_REVENUE
    } else {
        tax_income
    };
    let tax_rounded = js_round(tax_scaled) + neighborhood_tax;
    let prosperity = compute_prosperity(buildings, has_bread, has_cider);
    let upkeep = operating_costs(mode, raw_upkeep);
    let balance = tax_rounded + prosperity.bonus - upkeep;
    let resident_share = household_share(mode, balance);

    EconomyResult {
        tax_income_per_cycle: tax_rounded,
        upkeep_per_cycle: upkeep,
        prosperity_per_cycle: prosperity.bonus,
        resident_share,
        net_per_cycle: balance - resident_share,
        pop_tier_1: pop[1],
        pop_tier_2: pop[2],
        pop_tier_3: pop[3],
        total_population,
        storage_capacity: storage,
        prosperity,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_tax_upkeep_prosperity_and_household_share() {
        let buildings = [
            // Kontor (3x3, finished, storageBonus ignored for kontor)
            KIND_KONTOR,
            10,
            10,
            0,
            1,
            0,
            60,
            FLAG_FINISHED,
            // House tier 2, 15 residents, finished
            KIND_HOUSE,
            14,
            10,
            15,
            2,
            0,
            0,
            FLAG_FINISHED,
            // Tavern nearby, finished, upkeep 5
            KIND_TAVERN,
            16,
            10,
            0,
            1,
            5,
            0,
            FLAG_FINISHED,
        ];
        let res = compute_economy(&buildings, 1, 2, false, false, false, 0, 0, true, true);
        assert_eq!(res.total_population, 15);
        assert_eq!(res.pop_tier_2, 15);
        assert_eq!(res.tax_income_per_cycle, js_round(15.0 * 1.45));
        assert_eq!(res.prosperity.tavern_houses, 1);
        assert_eq!(res.prosperity.bonus, js_round(15.0 * 0.15 * 2.0));
        assert_eq!(res.upkeep_per_cycle, 5);
        assert_eq!(res.storage_capacity, 60);
    }
}
