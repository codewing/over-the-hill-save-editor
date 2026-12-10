//! cargo run --example roundtrip -- <save.json>: checks that an empty plan keeps the save byte-identical.
fn main() {
    let path = std::env::args().nth(1).expect("path to save json");
    let text = std::fs::read_to_string(&path).expect("read save");
    let out = otu_core::save::apply(&text, &Default::default()).expect("apply");
    let s = otu_core::save::summarize(&text).expect("summary");
    println!("profile {} areas {} items {} identical={}", s.profile_name, s.areas.len(), s.items.len(), out == text);
}
