//! Penjelajah folder bersama: tidak mengikuti pintasan/junction, jumlah berkas dibatasi.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const LIMIT: usize = 400_000;

pub fn files(root: &Path) -> io::Result<Vec<(PathBuf, u64)>> {
    fs::read_dir(root)?;
    let mut out = Vec::new();
    let mut dirs = vec![root.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        let Ok(list) = fs::read_dir(&dir) else { continue };
        for entry in list.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                dirs.push(entry.path());
            } else if kind.is_file() {
                if out.len() >= LIMIT {
                    return Ok(out);
                }
                let size = entry.metadata().map_or(0, |m| m.len());
                out.push((entry.path(), size));
            }
        }
    }
    Ok(out)
}

pub fn mb(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / 1_048_576.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn lists_nested_files() {
        let dir = TestDir::new(&[("a", b"12"), ("x/y/b", b"345")]);
        let mut sizes: Vec<_> = files(&dir.0).unwrap().iter().map(|f| f.1).collect();
        sizes.sort();
        assert_eq!(sizes, [2, 3]);
    }

    #[test]
    fn missing_folder_is_an_error() {
        let dir = TestDir::new(&[]);
        assert!(files(&dir.0.join("tidak-ada")).is_err());
    }

    #[test]
    fn formats_megabytes() {
        assert_eq!(mb(1_572_864), "1.5 MB");
    }
}
