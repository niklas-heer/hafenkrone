use hafenkrone_mobility::{City, DAY, POPULATION, SEED};
use std::{fs, time::Instant};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::path::Path::new(".lab/mobility");
    let roads = fs::read_to_string(dir.join("roads.txt"))?;
    let start = Instant::now();
    let mut city = City::new(&roads)?;
    let setup_ms = start.elapsed().as_secs_f64() * 1000.;
    let samples = 3 * DAY;
    let mut timings = Vec::with_capacity(samples);
    let mut moves = 0;
    let mut peak = 0;
    for _ in 0..DAY {
        city.tick();
    }
    let before = city.arrivals();
    for _ in 0..samples {
        let start = Instant::now();
        let walking = city.tick();
        timings.push(start.elapsed().as_secs_f64() * 1000.);
        moves += walking;
        peak = peak.max(walking);
    }
    let arrivals = (city.arrivals() - before) as usize;
    assert_eq!(arrivals, 3 * POPULATION * 3);
    timings.sort_by(f64::total_cmp);
    let mean_ms = timings.iter().sum::<f64>() / samples as f64;
    let p95_ms = timings[(samples * 95).div_ceil(100) - 1];
    let count = city.road_count();
    let report = format!(
        r#"{{"population":{POPULATION},"seed":{SEED},"roads":{count},"ticks":{samples},"arrivals":{arrivals},"movingTicks":{moves},"peak":{peak},"setupMs":{setup_ms},"meanMs":{mean_ms},"p95Ms":{p95_ms}}}"#
    );
    println!("{report}");
    let trace = city.capture()?;
    let bytes = trace
        .into_iter()
        .flat_map(f32::to_le_bytes)
        .collect::<Vec<_>>();
    fs::write(dir.join("walkers.bin"), bytes)?;
    fs::write(dir.join("crowd-native.json"), report)?;
    Ok(())
}
