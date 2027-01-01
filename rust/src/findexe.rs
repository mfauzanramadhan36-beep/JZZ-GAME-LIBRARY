//! Mencari file .exe utama sebuah game (maksimal 3 level folder).

use regex::{Regex, RegexBuilder};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_DEPTH: u32 = 3;

struct Candidate {
    path: PathBuf,
    depth: u32,
    size: u64,
    base: String,
}

/// Aturan nama yang dilewati; polanya dikirim dari main.js supaya cukup diubah di satu tempat.
pub struct Rules {
    skip_file: Regex,
    skip_dir: Regex,
}

impl Rules {
    pub fn new(file: &str, dir: &str) -> Result<Self, regex::Error> {
        let build = |p: &str| RegexBuilder::new(p).case_insensitive(true).build();
        Ok(Self { skip_file: build(file)?, skip_dir: build(dir)? })
    }
}

/// Huruf kecil, hanya a-z dan 0-9.
fn normalize(s: &str) -> String {
    s.to_lowercase().chars().filter(char::is_ascii_alphanumeric).collect()
}

fn walk(dir: &Path, depth: u32, rules: &Rules, found: &mut Vec<Candidate>) {
    let Ok(list) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = list.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let Ok(kind) = entry.file_type() else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        if kind.is_dir() {
            if depth < MAX_DEPTH && !rules.skip_dir.is_match(&name) {
                walk(&entry.path(), depth + 1, rules, found);
            }
        } else if name.to_ascii_lowercase().ends_with(".exe") && !rules.skip_file.is_match(&name) {
            let Ok(meta) = fs::metadata(entry.path()) else { continue };
            let base = normalize(&name[..name.len() - 4]);
            found.push(Candidate { path: entry.path(), depth, size: meta.len(), base });
        }
    }
}

/// Makin besar makin mungkin: ukuran (MB), bonus nama mirip folder, penalti kedalaman.
fn score(c: &Candidate, folder: &str) -> f64 {
    let similar = !folder.is_empty()
        && c.base.len() > 2
        && (folder.contains(&c.base) || c.base.contains(folder));
    c.size as f64 / 1e6 + if similar { 1000.0 } else { 0.0 } - f64::from(c.depth) * 5.0
}

pub fn find(dir: &Path, rules: &Rules) -> Option<PathBuf> {
    let folder = dir.file_name().map(|n| normalize(&n.to_string_lossy())).unwrap_or_default();
    let mut found = Vec::new();
    walk(dir, 0, rules, &mut found);
    // kalau skor sama, yang ditemukan lebih dulu menang
    let mut best: Option<(f64, Candidate)> = None;
    for c in found {
        let s = score(&c, &folder);
        if best.as_ref().map_or(true, |(top, _)| s > *top) {
            best = Some((s, c));
        }
    }
    best.map(|(_, c)| c.path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_membuang_tanda_baca() {
        assert_eq!(normalize("GTA: San-Andreas 2"), "gtasanandreas2");
    }

    #[test]
    fn nama_mirip_folder_menang_atas_ukuran() {
        let make = |base: &str, size| Candidate { path: PathBuf::new(), depth: 0, size, base: base.into() };
        assert!(score(&make("hades", 1_000_000), "hades") > score(&make("lain", 500_000_000), "hades"));
    }
}
