//! Membaca manifes Epic Games Launcher (*.item, format JSON).

use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Data game dari satu manifes, atau None kalau bukan game yang siap dimainkan.
fn parse(text: &str) -> Option<Value> {
    let j: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let field = |k: &str| j[k].as_str().unwrap_or("");
    let (app, name, dir) = (field("AppName"), field("DisplayName"), field("InstallLocation"));
    if app.is_empty() || name.is_empty() || dir.is_empty() {
        return None;
    }
    if j["bIsIncompleteInstall"].as_bool().unwrap_or(false) {
        return None; // belum selesai dipasang
    }
    let main = field("MainGameAppName");
    if !main.is_empty() && main != app {
        return None; // DLC atau add-on
    }
    let categories: Vec<String> = j["AppCategories"]
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).map(str::to_lowercase).collect())
        .unwrap_or_default();
    let has = |c: &str| categories.iter().any(|x| x == c);
    if has("applications") && !has("games") {
        return None; // Unreal Engine dan sejenisnya
    }
    Some(json!({
        "appName": app, "name": name, "dir": dir,
        "launch": field("LaunchExecutable"),
        "ns": field("CatalogNamespace"), "item": field("CatalogItemId"),
    }))
}

/// Larik JSON berisi semua game. Galat kalau folder manifes tidak ada (Epic tidak terpasang).
pub fn games(manifests: &Path) -> std::io::Result<String> {
    let mut files: Vec<PathBuf> = fs::read_dir(manifests)?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("item")))
        .collect();
    files.sort();
    let mut seen = HashSet::new();
    let found: Vec<Value> = files
        .iter()
        .filter_map(|f| parse(&fs::read_to_string(f).ok()?))
        .filter(|g| g["dir"].as_str().is_some_and(|d| Path::new(d).exists()))
        .filter(|g| seen.insert(g["appName"].to_string()))
        .collect();
    Ok(Value::Array(found).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dlc_dilewati() {
        let dlc = r#"{"AppName":"dlc","DisplayName":"D","InstallLocation":"x","MainGameAppName":"induk"}"#;
        assert!(parse(dlc).is_none());
    }
}
