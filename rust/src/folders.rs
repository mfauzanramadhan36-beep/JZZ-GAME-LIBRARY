//! Subfolder yang paling banyak memakan tempat di folder game.

use crate::walk;
use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};

fn totals(root: &Path, files: &[(PathBuf, u64)]) -> Vec<(String, u64)> {
    let mut sum: HashMap<String, u64> = HashMap::new();
    for (path, size) in files {
        let inside = path.strip_prefix(root).unwrap_or(path);
        let mut parts = inside.components();
        let first = parts.next();
        // berkas yang langsung ada di folder utama digabung jadi satu baris
        let key = match (first, parts.next()) {
            (Some(dir), Some(_)) => dir.as_os_str().to_string_lossy().into_owned(),
            _ => "(berkas di folder utama)".into(),
        };
        *sum.entry(key).or_default() += size;
    }
    let mut list: Vec<_> = sum.into_iter().collect();
    list.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    list
}

pub fn run(root: &Path) -> io::Result<String> {
    let list = totals(root, &walk::files(root)?);
    let all: u64 = list.iter().map(|x| x.1).sum();
    if all == 0 {
        return Ok("Folder kosong.".into());
    }
    let mut out = format!("Total: {}\n\n", walk::mb(all));
    for (name, size) in list.iter().take(12) {
        let percent = *size as f64 * 100.0 / all as f64;
        out += &format!("{percent:.0}%  -  {}  -  {name}\n", walk::mb(*size));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_by_first_folder() {
        let root = Path::new("g");
        let files = [(root.join("data").join("a"), 5), (root.join("data").join("b"), 5), (root.join("x.exe"), 1)];
        let list = totals(root, &files);
        assert_eq!(list[0], ("data".to_string(), 10));
        assert_eq!(list[1].1, 1);
    }
}
