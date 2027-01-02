//! Catatan isi folder game, untuk melihat apa yang berubah (misalnya setelah update atau pasang mod).
//! Yang dibandingkan ukuran dan waktu ubah, bukan isi berkas. Folder game tidak diubah.

use crate::walk;
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::time::UNIX_EPOCH;

type Record = BTreeMap<String, (u64, u64)>;

fn read_folder(root: &Path) -> io::Result<Record> {
    Ok(walk::files(root)?
        .into_iter()
        .map(|(path, size)| {
            let time = path
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            let name = path.strip_prefix(root).unwrap_or(&path).display().to_string();
            (name, (size, time))
        })
        .collect())
}

fn encode(record: &Record) -> String {
    record.iter().map(|(name, (size, time))| format!("{size}\t{time}\t{name}\n")).collect()
}

fn decode(text: &str) -> Record {
    text.lines()
        .filter_map(|line| {
            let mut part = line.splitn(3, '\t');
            let size = part.next()?.parse().ok()?;
            let time = part.next()?.parse().ok()?;
            Some((part.next()?.to_string(), (size, time)))
        })
        .collect()
}

pub fn save(root: &Path, file: &Path) -> io::Result<String> {
    let record = read_folder(root)?;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(file, encode(&record))?;
    Ok(format!("Kondisi {} berkas sudah dicatat.", record.len()))
}

fn diff(old: &Record, new: &Record) -> String {
    let added: Vec<_> = new.keys().filter(|k| !old.contains_key(*k)).collect();
    let removed: Vec<_> = old.keys().filter(|k| !new.contains_key(*k)).collect();
    let changed: Vec<_> = new
        .iter()
        .filter(|(k, v)| old.get(*k).is_some_and(|o| o != *v))
        .map(|(k, _)| k)
        .collect();
    let mut out = String::new();
    for (title, list) in [("Baru", added), ("Hilang", removed), ("Berubah", changed)] {
        out += &format!("{title}: {}\n", list.len());
        for name in list.iter().take(5) {
            out += &format!("  {name}\n");
        }
    }
    out
}

pub fn compare(root: &Path, file: &Path) -> io::Result<String> {
    let Ok(text) = fs::read_to_string(file) else {
        return Ok("Belum ada catatan. Pilih \"Catat kondisi folder\" dulu.".into());
    };
    Ok(diff(&decode(&text), &read_folder(root)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_changes() {
        let old = decode("1\t1\ta\n2\t2\tb\n");
        let new = decode("9\t1\ta\n3\t3\tc\n");
        assert_eq!(diff(&old, &new), "Baru: 1\n  c\nHilang: 1\n  b\nBerubah: 1\n  a\n");
        assert_eq!(decode(&encode(&old)), old);
    }
}
