//! Berkas yang paling baru diubah di folder game (save, pembaruan, mod).

use crate::walk;
use std::io;
use std::path::Path;
use std::time::SystemTime;

fn age(seconds: u64) -> String {
    match seconds {
        0..=59 => "baru saja".into(),
        60..=3599 => format!("{} menit lalu", seconds / 60),
        3600..=86_399 => format!("{} jam lalu", seconds / 3600),
        _ => format!("{} hari lalu", seconds / 86_400),
    }
}

pub fn run(root: &Path) -> io::Result<String> {
    let now = SystemTime::now();
    let mut list: Vec<_> = walk::files(root)?
        .into_iter()
        .filter_map(|(path, _)| Some((path.metadata().ok()?.modified().ok()?, path)))
        .collect();
    list.sort_by(|a, b| b.0.cmp(&a.0));
    let mut out = String::new();
    for (time, path) in list.iter().take(12) {
        let seconds = now.duration_since(*time).map_or(0, |d| d.as_secs());
        let name = path.strip_prefix(root).unwrap_or(path);
        out += &format!("{}  -  {}\n", age(seconds), name.display());
    }
    Ok(if out.is_empty() { "Folder kosong.".into() } else { out })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn describes_age() {
        assert_eq!(age(5), "baru saja");
        assert_eq!(age(120), "2 menit lalu");
        assert_eq!(age(7200), "2 jam lalu");
        assert_eq!(age(172_800), "2 hari lalu");
    }

    #[test]
    fn empty_folder() {
        let dir = TestDir::new(&[]);
        assert_eq!(run(&dir.0).unwrap(), "Folder kosong.");
    }
}
