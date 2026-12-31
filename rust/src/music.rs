//! Mencari semua berkas lagu (maks. kedalaman 8).

use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};

const EXTENSIONS: [&str; 7] = ["mp3", "wav", "ogg", "oga", "opus", "m4a", "flac"];
const MAX_DEPTH: u32 = 8;

fn is_audio(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        e.eq_ignore_ascii_case("aac") || EXTENSIONS.iter().any(|x| e.eq_ignore_ascii_case(x))
    })
}

/// Urutan alami: "Lagu 2" sebelum "Lagu 10", huruf besar/kecil diabaikan.
fn natural(a: &str, b: &str) -> Ordering {
    let (a, b) = (a.to_lowercase(), b.to_lowercase());
    let (mut x, mut y) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (Some(p), Some(q)) if p.is_ascii_digit() && q.is_ascii_digit() => {
                let number = |it: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut n: u128 = 0;
                    while let Some(d) = it.peek().and_then(|c| c.to_digit(10)) {
                        n = n.saturating_mul(10).saturating_add(d.into());
                        it.next();
                    }
                    n
                };
                match number(&mut x).cmp(&number(&mut y)) {
                    Ordering::Equal => {}
                    other => return other,
                }
            }
            (p, q) => match p.cmp(&q) {
                Ordering::Equal => {
                    x.next();
                    y.next();
                }
                other => return other,
            },
        }
    }
}

fn walk(dir: &Path, depth: u32, max: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= max || depth > MAX_DEPTH {
        return;
    }
    let Ok(list) = fs::read_dir(dir) else { return };
    let mut items: Vec<_> = list
        .flatten()
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e))
        .filter(|(name, _)| !name.starts_with('.'))
        .collect();
    items.sort_by(|a, b| natural(&a.0, &b.0));
    for (_, entry) in items {
        if out.len() >= max {
            return;
        }
        let path = entry.path();
        if entry.file_type().is_ok_and(|t| t.is_dir()) {
            walk(&path, depth + 1, max, out);
        } else if is_audio(&path) {
            out.push(path);
        }
    }
}

pub fn scan(root: &Path, max: usize) -> Vec<PathBuf> {
    let mut out = Vec::new();
    walk(root, 0, max, &mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn angka_diurutkan_sebagai_angka() {
        assert_eq!(natural("Lagu 2.mp3", "lagu 10.mp3"), Ordering::Less);
    }
}
