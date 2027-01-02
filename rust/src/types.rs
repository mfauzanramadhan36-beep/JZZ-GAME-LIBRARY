//! Rincian isi folder game menurut jenis berkas.

use crate::walk;
use std::collections::HashMap;
use std::io;
use std::path::Path;

pub fn run(root: &Path) -> io::Result<String> {
    let mut groups: HashMap<String, (u64, u64)> = HashMap::new();
    let mut total = 0;
    for (path, size) in walk::files(root)? {
        let ext = path
            .extension()
            .map_or("(tanpa ekstensi)".into(), |e| format!(".{}", e.to_string_lossy().to_lowercase()));
        let group = groups.entry(ext).or_default();
        group.0 += size;
        group.1 += 1;
        total += size;
    }
    let mut list: Vec<_> = groups.into_iter().collect();
    list.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then_with(|| a.0.cmp(&b.0)));
    let mut out = format!("Total: {}\n\n", walk::mb(total));
    for (ext, (size, count)) in list.iter().take(12) {
        out += &format!("{ext}  -  {}  ({count} berkas)\n", walk::mb(*size));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn groups_without_case() {
        let dir = TestDir::new(&[("a.PAK", b"1"), ("b.pak", b"2"), ("c", b"3")]);
        let out = run(&dir.0).unwrap();
        assert!(out.contains(".pak  -  0.0 MB  (2 berkas)"));
        assert!(out.contains("(tanpa ekstensi)"));
    }
}
