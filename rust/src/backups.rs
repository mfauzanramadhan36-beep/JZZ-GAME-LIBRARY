//! Daftar cadangan library (library-TTTT-BB-HH.json) di folder cloud, terbaru dulu.

use serde_json::{json, Value};
use std::fs;
use std::io;
use std::path::Path;

fn date_of(name: &str) -> Option<&str> {
    let date = name.strip_prefix("library-")?.strip_suffix(".json")?;
    let ok = date.len() == 10
        && date.bytes().enumerate().all(|(i, c)| match i {
            4 | 7 => c == b'-',
            _ => c.is_ascii_digit(),
        });
    ok.then_some(date)
}

pub fn run(root: &Path) -> io::Result<String> {
    let mut list = Vec::new();
    for entry in fs::read_dir(root)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(date) = date_of(&name) else { continue };
        let data = fs::read(entry.path()).unwrap_or_default();
        let count = serde_json::from_slice::<Value>(&data)
            .ok()
            .and_then(|v| v.as_array().map(Vec::len))
            .unwrap_or(0);
        list.push((name.clone(), json!({ "name": name, "date": date, "size": data.len(), "n": count })));
    }
    list.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(Value::Array(list.into_iter().map(|x| x.1).collect()).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn accepts_only_backup_names() {
        assert_eq!(date_of("library-2026-12-30.json"), Some("2026-12-30"));
        assert_eq!(date_of("library-lama.json"), None);
        assert_eq!(date_of("library.json"), None);
    }

    #[test]
    fn newest_first_and_broken_file_counts_zero() {
        let dir = TestDir::new(&[("library-2026-01-01.json", b"[1,2]"), ("library-2026-02-01.json", b"rusak")]);
        let list: Value = serde_json::from_str(&run(&dir.0).unwrap()).unwrap();
        assert_eq!(list[0]["n"], 0);
        assert_eq!(list[1]["n"], 2);
    }
}
