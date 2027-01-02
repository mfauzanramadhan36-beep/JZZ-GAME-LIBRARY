//! Uji mandiri: membuat folder contoh di Temp, menjalankan tiap fungsi, lalu menghapusnya.

use crate::{epic, findexe, games, music, shots, size, steam};
use std::fs;
use std::io;
use std::path::Path;

fn write(root: &Path, file: &str, text: &str) -> io::Result<()> {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    fs::write(path, text)
}

fn prepare(root: &Path) -> io::Result<()> {
    write(root, "game/Contoh/Contoh.exe", "12345")?;
    write(root, "lagu/a.mp3", "")?;
    write(root, "video/Captures/Contoh 2026-11-24.png", "")?;
    write(root, "steam/steamapps/common/Contoh/x", "")?;
    write(
        root,
        "steam/steamapps/appmanifest_10.acf",
        r#""AppState" { "appid" "10" "name" "Contoh" "installdir" "Contoh" "StateFlags" "4" }"#,
    )?;
    fs::create_dir_all(root.join("epic"))
}

/// Teks laporan, satu baris per fungsi, dan apakah semuanya berhasil.
pub fn run() -> io::Result<(String, bool)> {
    let root = std::env::temp_dir().join(format!("jzz-cek-{}", std::process::id()));
    prepare(&root)?;
    let rules = findexe::Rules::new("unins|setup", "^redist$").map_err(io::Error::other)?;
    let game_root = root.join("game");

    let results = [
        ("Ukuran game", size::run(game_root.clone(), 100).is_ok_and(|s| s.contains("\"bytes\":5,"))),
        ("Cari .exe", findexe::find(&game_root.join("Contoh"), &rules).is_some()),
        ("Pindai folder game", games::scan(&game_root, &rules).is_ok_and(|g| g.len() == 1)),
        ("Cari lagu", music::scan(&root.join("lagu"), 10).len() == 1),
        ("Cari screenshot", shots::find(&root.join("video"), "Contoh", None).len() == 1),
        ("Game Steam", steam::games(&root.join("steam"), "^proton", "1").is_ok_and(|s| s.starts_with("10\t"))),
        ("Game Epic", epic::games(&root.join("epic")).is_ok_and(|s| s == "[]")),
    ];
    let _ = fs::remove_dir_all(&root); // hanya folder buatan sendiri

    let ok = results.iter().all(|(_, passed)| *passed);
    let report = results
        .iter()
        .map(|(name, passed)| format!("[{}] {name}\n", if *passed { "OK" } else { "GAGAL" }))
        .collect();
    Ok((report, ok))
}
