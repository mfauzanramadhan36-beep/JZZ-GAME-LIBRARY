//! Mencari berkas kembar (isi sama persis) berukuran minimal 1 MB. Hanya melaporkan.

use crate::walk;
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

const MIN: u64 = 1_048_576;

/// Membandingkan dua berkas berukuran sama, potongan demi potongan.
fn same(a: &Path, b: &Path) -> io::Result<bool> {
    let (mut a, mut b) = (File::open(a)?, File::open(b)?);
    let (mut x, mut y) = (vec![0; 65_536], vec![0; 65_536]);
    loop {
        let n = a.read(&mut x)?;
        if n == 0 {
            return Ok(true);
        }
        if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] {
            return Ok(false);
        }
    }
}

pub fn run(root: &Path) -> io::Result<String> {
    let mut by_size: HashMap<u64, Vec<PathBuf>> = HashMap::new();
    for (path, size) in walk::files(root)? {
        if size >= MIN {
            by_size.entry(size).or_default().push(path);
        }
    }
    let mut sizes: Vec<_> = by_size.into_iter().filter(|(_, v)| v.len() > 1).collect();
    sizes.sort_by(|a, b| b.0.cmp(&a.0));

    let name = |p: &Path| p.strip_prefix(root).unwrap_or(p).display().to_string();
    let mut out = String::new();
    let mut shown = 0;
    'all: for (size, mut paths) in sizes {
        paths.sort();
        while paths.len() > 1 {
            let first = paths.remove(0);
            let (copies, rest): (Vec<_>, Vec<_>) =
                paths.into_iter().partition(|p| same(&first, p).unwrap_or(false));
            paths = rest;
            if copies.is_empty() {
                continue;
            }
            out += &format!("{}:\n  {}\n", walk::mb(size), name(&first));
            for c in &copies {
                out += &format!("  {}\n", name(c));
            }
            shown += 1;
            if shown == 6 {
                break 'all;
            }
        }
    }
    Ok(if out.is_empty() { "Tidak ada berkas kembar.".into() } else { out })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn same_size_different_content_is_not_a_copy() {
        let (a, mut b) = (vec![1u8; MIN as usize], vec![1u8; MIN as usize]);
        *b.last_mut().unwrap() = 2;
        let dir = TestDir::new(&[("a", &a), ("b", &b)]);
        assert_eq!(run(&dir.0).unwrap(), "Tidak ada berkas kembar.");
    }

    #[test]
    fn finds_copies() {
        let a = vec![7u8; MIN as usize];
        let dir = TestDir::new(&[("a", &a), ("b", &a)]);
        assert_eq!(run(&dir.0).unwrap(), "1.0 MB:\n  a\n  b\n");
    }
}
