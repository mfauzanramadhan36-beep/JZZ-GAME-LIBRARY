//! Hal yang sering bikin masalah: berkas 0 byte, folder kosong, alamat terlalu panjang.
//! Hanya melaporkan. Berkas 0 byte atau folder kosong bisa saja memang bawaan game.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Batas lama alamat berkas di Windows.
const MAX_PATH: usize = 260;
const MAX_DIRS: usize = 100_000;

#[derive(Default)]
struct Found {
    zero: Vec<PathBuf>,
    empty: Vec<PathBuf>,
    long: Vec<PathBuf>,
}

fn scan(root: &Path) -> io::Result<Found> {
    fs::read_dir(root)?;
    let mut found = Found::default();
    let mut dirs = vec![root.to_path_buf()];
    let mut seen = 0;
    while let Some(dir) = dirs.pop() {
        seen += 1;
        if seen > MAX_DIRS {
            break;
        }
        let Ok(list) = fs::read_dir(&dir) else { continue };
        let mut items = 0;
        for entry in list.flatten() {
            items += 1;
            let path = entry.path();
            if path.as_os_str().len() >= MAX_PATH {
                found.long.push(path.clone());
            }
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                dirs.push(path);
            } else if kind.is_file() && entry.metadata().is_ok_and(|m| m.len() == 0) {
                found.zero.push(path);
            }
        }
        if items == 0 && dir != root {
            found.empty.push(dir);
        }
    }
    Ok(found)
}

pub fn run(root: &Path) -> io::Result<String> {
    let found = scan(root)?;
    let mut out = String::new();
    for (title, mut list) in [
        ("Berkas 0 byte", found.zero),
        ("Folder kosong", found.empty),
        ("Alamat terlalu panjang", found.long),
    ] {
        list.sort();
        out += &format!("{title}: {}\n", list.len());
        for path in list.iter().take(5) {
            out += &format!("  {}\n", path.strip_prefix(root).unwrap_or(path).display());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_zero_and_empty() {
        let root = std::env::temp_dir().join(format!("jzz-problems-{}", std::process::id()));
        fs::create_dir_all(root.join("kosong")).unwrap();
        fs::write(root.join("nol.dat"), b"").unwrap();
        let found = scan(&root).unwrap();
        fs::remove_dir_all(&root).unwrap();
        assert_eq!((found.zero.len(), found.empty.len()), (1, 1));
    }
}
