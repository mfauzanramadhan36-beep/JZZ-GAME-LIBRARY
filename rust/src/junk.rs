//! Mencari berkas sisa (log, dump crash, sementara). Hanya melaporkan, tidak menghapus.

use crate::walk;
use std::io;
use std::path::Path;

const EXTS: [&str; 5] = ["log", "dmp", "mdmp", "tmp", "old"];

fn is_junk(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTS.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

pub fn run(root: &Path) -> io::Result<String> {
    let mut found = walk::files(root)?;
    found.retain(|(p, _)| is_junk(p));
    if found.is_empty() {
        return Ok("Tidak ada berkas sisa.".into());
    }
    found.sort_by(|a, b| b.1.cmp(&a.1));
    let total = found.iter().map(|f| f.1).sum();
    let mut out = format!("{} berkas, {} (tidak dihapus)\n\n", found.len(), walk::mb(total));
    for (path, size) in found.iter().take(12) {
        let name = path.strip_prefix(root).unwrap_or(path);
        out += &format!("{}  -  {}\n", walk::mb(*size), name.display());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn reports_but_keeps_files() {
        let dir = TestDir::new(&[("crash.DMP", b"x"), ("game.exe", b"x")]);
        let out = run(&dir.0).unwrap();
        assert!(out.contains("crash.DMP") && !out.contains("game.exe"));
        assert!(dir.0.join("crash.DMP").exists());
    }

    #[test]
    fn clean_folder() {
        let dir = TestDir::new(&[("game.exe", b"x")]);
        assert_eq!(run(&dir.0).unwrap(), "Tidak ada berkas sisa.");
    }
}
