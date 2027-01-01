//! Info pemasangan untuk Halaman Game: versi/build, ukuran, waktu pembaruan. Hanya membaca.
//! Pindahan dari installInfo di app/launchers.js.

use crate::steam::{read_vdf, Value as Vdf};
use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

fn modified_ms(path: &Path) -> Option<u64> {
    let time = fs::metadata(path).ok()?.modified().ok()?;
    let ns = time.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    Some(((ns + 500_000) / 1_000_000) as u64)
}

/// `file` = appmanifest_<id>.acf
fn steam(file: &Path, out: &mut Map<String, Value>) -> Option<()> {
    let vdf = read_vdf(file)?;
    let state = vdf.get("AppState")?;
    let text = |key| state.get(key).map(Vdf::text);
    let number = |key| text(key).and_then(|t| t.parse::<u64>().ok()).unwrap_or(0);
    let (flags, target, build) = (number("StateFlags"), number("TargetBuildID"), number("buildid"));
    if build != 0 {
        out.insert("build".into(), json!(build.to_string()));
    }
    if number("SizeOnDisk") != 0 {
        out.insert("size".into(), json!(number("SizeOnDisk")));
    }
    if number("LastUpdated") != 0 {
        out.insert("updated".into(), json!(number("LastUpdated").saturating_mul(1000)));
    }
    if let Some(auto) = text("AutoUpdateBehavior") {
        let label = match auto.parse::<u32>() {
            Ok(0) => "Selalu diperbarui",
            Ok(1) => "Perbarui hanya saat dibuka",
            Ok(2) => "Prioritas tinggi",
            _ => "",
        };
        out.insert("auto".into(), json!(label));
    }
    // yang belakangan menang, sama seperti versi JavaScript
    let mut status = None;
    if flags & 2 != 0 || (target != 0 && build != 0 && target != build) {
        status = Some("Pembaruan tertunda");
    }
    if flags & (256 | 1024) != 0 {
        status = Some("Sedang diperbarui");
    }
    if flags & 512 != 0 {
        status = Some("Pembaruan dijeda");
    }
    if let Some(s) = status {
        out.insert("state".into(), json!(s));
    }
    Some(())
}

/// `dir` = folder manifes Epic (*.item)
fn epic(dir: &Path, app: &str, out: &mut Map<String, Value>) -> Option<()> {
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("item")) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else { continue };
        let Ok(item) = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')) else { continue };
        if item["AppName"].as_str() != Some(app) {
            continue;
        }
        if let Some(version) = item["AppVersionString"].as_str().filter(|v| !v.is_empty()) {
            out.insert("ver".into(), json!(version.chars().take(80).collect::<String>()));
        }
        if let Some(size) = item["InstallSize"].as_u64().filter(|&s| s != 0) {
            out.insert("size".into(), json!(size));
        }
        out.insert("updated".into(), json!(modified_ms(&path)?));
        out.insert("approx".into(), json!(true));
        break;
    }
    Some(())
}

pub fn run(path: &Path, store: &str, app: &str) -> String {
    let mut out = Map::new();
    match store {
        "steam" => {
            steam(path, &mut out);
        }
        "epic" => {
            epic(path, app, &mut out);
        }
        _ => {
            if let Some(time) = modified_ms(path) {
                out.insert("updated".into(), json!(time));
                out.insert("approx".into(), json!(true));
            }
        }
    }
    Value::Object(out).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn reads_steam_manifest() {
        let dir = TestDir::new(&[("a.acf", br#""AppState" { "buildid" "5" "TargetBuildID" "6" "SizeOnDisk" "10" }"#)]);
        let out: Value = serde_json::from_str(&run(&dir.0.join("a.acf"), "steam", "")).unwrap();
        assert_eq!(out, json!({ "build": "5", "size": 10, "state": "Pembaruan tertunda" }));
    }

    #[test]
    fn missing_file_gives_empty_object() {
        assert_eq!(run(Path::new("tidak-ada"), "exe", ""), "{}");
    }
}
