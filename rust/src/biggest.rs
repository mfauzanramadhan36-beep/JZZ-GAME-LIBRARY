//! Mencari berkas terbesar di sebuah folder game. Hanya membaca.

use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::fs;
use std::path::{Path, PathBuf};

const FILE_LIMIT: u32 = 400_000;

/// Mengembalikan sampai `count` pasangan (ukuran, jalur), dari yang terbesar.
pub fn find(root: &Path, count: usize) -> std::io::Result<Vec<(u64, PathBuf)>> {
    fs::read_dir(root)?;
    let mut top = BinaryHeap::new(); // yang terkecil selalu di puncak
    let mut dirs = vec![root.to_path_buf()];
    let mut seen = 0;
    while let Some(dir) = dirs.pop() {
        let Ok(list) = fs::read_dir(&dir) else { continue };
        for entry in list.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                dirs.push(entry.path());
            } else if kind.is_file() && seen < FILE_LIMIT {
                seen += 1;
                let Ok(meta) = entry.metadata() else { continue };
                top.push(Reverse((meta.len(), entry.path())));
                if top.len() > count {
                    top.pop(); // buang yang paling kecil
                }
            }
        }
    }
    Ok(top.into_sorted_vec().into_iter().map(|Reverse(item)| item).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_tidak_ada_menjadi_galat() {
        assert!(find(Path::new("folder-yang-tidak-ada"), 5).is_err());
    }
}
