//! Mencari screenshot sebuah game: Steam, Xbox Game Bar, dan NVIDIA (maks. 150).

use regex::Regex;
use std::fs;
use std::path::{Path, PathBuf};

const IMAGES: [&str; 6] = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const MAX: usize = 150;

fn is_image(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| IMAGES.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// Isi folder, urut menurut nama. Folder yang tidak ada dianggap kosong.
fn list(dir: &Path) -> Vec<fs::DirEntry> {
    let mut out: Vec<_> = fs::read_dir(dir).map(|l| l.flatten().collect()).unwrap_or_default();
    out.sort_by_key(|e| e.file_name());
    out
}

fn images(dir: &Path) -> impl Iterator<Item = PathBuf> {
    list(dir)
        .into_iter()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
        .filter(|p| is_image(p))
}

fn normalize(s: &str) -> String {
    s.to_lowercase().chars().filter(char::is_ascii_alphanumeric).collect()
}

/// Setelah nama game harus ada tanggal atau kata "screenshot",
/// supaya gambar "Hades II" tidak dianggap milik "Hades".
fn is_capture_of(file: &str, game: &str, tail: &Regex) -> bool {
    file.to_lowercase().strip_prefix(game).is_some_and(|rest| tail.is_match(rest))
}

fn tail_rule() -> Regex {
    Regex::new(r"^[\s_.-]*(screenshot\b|\d{4}[-._]\d{2}|\d{8})").expect("pola tetap")
}

pub fn find(videos: &Path, name: &str, steam: Option<(&Path, &str)>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some((root, app_id)) = steam {
        for user in list(&root.join("userdata")) {
            let dir = user.path().join("760/remote").join(app_id).join("screenshots");
            out.extend(images(&dir));
        }
    }
    let name = name.trim().to_lowercase();
    if name.chars().count() >= 3 {
        let tail = tail_rule();
        out.extend(images(&videos.join("Captures")).filter(|p| {
            p.file_name().is_some_and(|f| is_capture_of(&f.to_string_lossy(), &name, &tail))
        }));
        let wanted = normalize(&name);
        for dir in list(videos) {
            if dir.path().is_dir() && normalize(&dir.file_name().to_string_lossy()) == wanted {
                out.extend(images(&dir.path()));
            }
        }
    }
    out.truncate(MAX);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sekuel_tidak_tertukar() {
        let tail = tail_rule();
        assert!(is_capture_of("Hades 2026-11-24 20-15-30.png", "hades", &tail));
        assert!(!is_capture_of("Hades II 2026-11-24.png", "hades", &tail));
    }
}
