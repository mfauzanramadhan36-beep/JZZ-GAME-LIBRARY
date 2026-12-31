//! jzz-core: bagian JZZ Game Library yang ditulis dengan Rust.
//! Berkasmu hanya dibaca; "check" menulis contoh sementara di folder Temp lalu menghapusnya.
//!
//!   jzz-core check
//!   jzz-core health   (daftar .exe dibaca dari stdin)
//!   jzz-core biggest <folder>
//!
//!   jzz-core size <folder> [batas_berkas]
//!   jzz-core games <folder> <pola_lewati_berkas> <pola_lewati_folder>
//!   jzz-core music <folder> [batas_lagu]
//!   jzz-core epic <folder_manifes>
//!   jzz-core steam <folder_steam> <pola_bukan_game> <id_bukan_game>
//!   jzz-core shots <folder_videos> <nama_game> [folder_steam app_id]
//!   jzz-core exe  <folder> <pola_lewati_berkas> <pola_lewati_folder>

mod biggest;
mod check;
mod epic;
mod findexe;
mod games;
mod health;
mod music;
mod shots;
mod size;
mod steam;

use std::env;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

fn run(args: &[OsString]) -> Result<String, String> {
    if args.first().is_some_and(|a| a == "health") {
        return Ok(health::run());
    }
    if args.first().is_some_and(|a| a == "check") {
        let (report, ok) = check::run().map_err(|e| format!("cek gagal: {e}"))?;
        return if ok { Ok(report) } else { Err(report) };
    }
    let text = |i: usize| args.get(i).and_then(|a| a.to_str());
    let dir = args.get(1).map(PathBuf::from).ok_or("folder belum diisi")?;
    match text(0) {
        Some("size") => {
            let limit = text(2).and_then(|a| a.parse().ok()).unwrap_or(400_000);
            size::run(dir, limit).map_err(|e| format!("folder tidak bisa dibaca: {e}"))
        }
        Some("exe") => {
            let (Some(file), Some(folder)) = (text(2), text(3)) else {
                return Err("pola belum diisi".into());
            };
            let rules = findexe::Rules::new(file, folder).map_err(|e| e.to_string())?;
            Ok(findexe::find(&dir, &rules)
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default())
        }
        Some("games") => {
            let (Some(file), Some(folder)) = (text(2), text(3)) else {
                return Err("pola belum diisi".into());
            };
            let rules = findexe::Rules::new(file, folder).map_err(|e| e.to_string())?;
            let found = games::scan(&dir, &rules).map_err(|e| e.to_string())?;
            Ok(found.iter().map(|(n, p)| format!("{n}\t{}\n", p.to_string_lossy())).collect())
        }
        Some("shots") => {
            let name = text(2).ok_or("nama game belum diisi")?;
            let steam = args.get(3).map(std::path::Path::new).zip(text(4));
            let found = shots::find(&dir, name, steam);
            Ok(found.iter().map(|p| format!("{}\n", p.to_string_lossy())).collect())
        }
        Some("steam") => {
            let (Some(name), Some(ids)) = (text(2), text(3)) else {
                return Err("pola belum diisi".into());
            };
            steam::games(&dir, name, ids).map_err(|e| e.to_string())
        }
        Some("biggest") => {
            let found = biggest::find(&dir, 5).map_err(|e| e.to_string())?;
            Ok(found.iter().map(|(size, p)| format!("{size}\t{}\n", p.to_string_lossy())).collect())
        }
        Some("epic") => epic::games(&dir).map_err(|e| e.to_string()),
        Some("music") => {
            let max = text(2).and_then(|a| a.parse().ok()).unwrap_or(5000);
            let found = music::scan(&dir, max);
            Ok(found.iter().map(|p| format!("{}\n", p.to_string_lossy())).collect())
        }
        _ => Err("perintah: size | exe | games | music | shots | steam | epic | biggest".into()),
    }
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    match run(&args) {
        Ok(out) => {
            print!("{out}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
