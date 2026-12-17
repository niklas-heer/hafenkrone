use hafenkrone_mobility::{District, SLOTS};
use std::{
    fs,
    io::{BufWriter, Write},
    time::Instant,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::path::Path::new(".lab/mobility");
    let roads = fs::read_to_string(dir.join("streets.txt"))?;
    let places = fs::read_to_string(dir.join("places.txt"))?;
    let start = Instant::now();
    let town = District::new(&roads, &places)?;
    println!(
        "Planned {} routines in {:?}, {} half-minutes waiting",
        town.assigned(),
        start.elapsed(),
        town.wait_slots()
    );
    let mut trace = BufWriter::new(fs::File::create(dir.join("district.bin"))?);
    for id in 0..town.assigned() {
        for v in town.routine(id) {
            trace.write_all(&v.to_le_bytes())?;
        }
    }
    for minute in 0..SLOTS {
        let frame = town.frame(minute);
        trace.write_all(&(frame.len() as u32).to_le_bytes())?;
        for v in frame {
            trace.write_all(&v.to_le_bytes())?;
        }
    }
    trace.flush()?;
    Ok(())
}
