//! Memindai satu folder berisi banyak game (tiap subfolder = 1 game) secara paralel.

use crate::findexe::{self, Rules};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;

/// Mengembalikan (nama folder, exe utama) berurutan menurut nama.
pub fn scan(root: &Path, rules: &Rules) -> std::io::Result<Vec<(String, PathBuf)>> {
    let mut dirs: Vec<PathBuf> = fs::read_dir(root)?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .collect();
    dirs.sort();
    let threads = thread::available_parallelism().map_or(4, |n| n.get()).clamp(2, 8);
    let per_thread = dirs.len().div_ceil(threads).max(1);
    Ok(thread::scope(|s| {
        let jobs: Vec<_> = dirs
            .chunks(per_thread)
            .map(|part| {
                s.spawn(move || {
                    part.iter()
                        .filter_map(|d| {
                            let name = d.file_name()?.to_string_lossy().into_owned();
                            Some((name, findexe::find(d, rules)?))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    }))
}
