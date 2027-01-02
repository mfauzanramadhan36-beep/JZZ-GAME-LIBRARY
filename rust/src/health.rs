//! Memeriksa apakah file .exe tiap game masih ada dan bentuknya benar. Hanya membaca.

use std::fs::File;
use std::io::{self, BufRead, Read};
use std::path::Path;

/// None berarti sehat, selain itu alasan masalahnya.
fn problem(path: &Path) -> Option<&'static str> {
    let Ok(mut file) = File::open(path) else {
        return Some("file tidak ditemukan atau tidak bisa dibuka");
    };
    let is_exe = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    if !is_exe {
        return None; // .bat, .lnk, .url cukup bisa dibuka
    }
    let mut head = [0u8; 2];
    // program Windows selalu diawali dua huruf "MZ"
    match file.read_exact(&mut head) {
        Ok(()) if &head == b"MZ" => None,
        _ => Some("file .exe rusak atau kosong"),
    }
}

/// Membaca satu jalur per baris dari stdin; keluaran "nomor_baris<TAB>alasan" untuk yang bermasalah.
pub fn run() -> String {
    io::stdin()
        .lock()
        .lines()
        .map_while(Result::ok)
        .enumerate()
        .filter_map(|(i, line)| problem(Path::new(line.trim())).map(|why| format!("{i}\t{why}\n")))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_hilang_terdeteksi() {
        assert!(problem(Path::new("tidak-ada.exe")).is_some());
    }
}
