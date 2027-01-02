//! Folder sinkronisasi yang umum (OneDrive, Dropbox, Google Drive). Dipindah dari cloudCandidates (main.js).
use serde_json::json;
use std::collections::HashSet;
use std::env;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

fn candidates(home: &Path) -> Vec<(String, PathBuf)> {
    let mut list = Vec::new();
    for (var, label) in [("OneDrive", "OneDrive"), ("OneDriveConsumer", "OneDrive"), ("OneDriveCommercial", "OneDrive (kantor/sekolah)")] {
        if let Some(dir) = env::var_os(var).filter(|v| !v.is_empty()) {
            list.push((label.to_string(), PathBuf::from(dir)));
        }
    }
    for entry in std::fs::read_dir(home).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.to_lowercase().starts_with("onedrive") {
            list.push((name, entry.path()));
        }
    }
    for name in ["Dropbox", "Google Drive"] {
        list.push((name.to_string(), home.join(name)));
    }
    for letter in 'D'..='Z' {
        for name in ["My Drive", "Drive Saya"] {
            list.push(("Google Drive".to_string(), format!("{letter}:\\{name}").into()));
        }
    }
    let mut seen = HashSet::new();
    list.retain(|(_, dir)| seen.insert(dir.to_string_lossy().to_lowercase()));
    list
}

/// JSON [{label, dir}] untuk folder yang ada. Diperiksa paralel, batas 800 ms (drive jaringan yang putus dilewati).
pub fn find(home: &Path) -> String {
    let checks: Vec<_> = candidates(home)
        .into_iter()
        .map(|(label, dir)| {
            let (send, receive) = mpsc::channel();
            let target = dir.clone();
            thread::spawn(move || send.send(target.is_dir()));
            (label, dir, receive)
        })
        .collect();
    let end = Instant::now() + Duration::from_millis(800);
    let found: Vec<_> = checks
        .into_iter()
        .filter(|(_, _, r)| r.recv_timeout(end.saturating_duration_since(Instant::now())).unwrap_or(false))
        .map(|(label, dir, _)| json!({ "label": label, "dir": dir.to_string_lossy() }))
        .collect();
    json!(found).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hanya_folder_yang_ada() {
        let home = std::env::temp_dir().join(format!("jzz-cloud-{}", std::process::id()));
        std::fs::create_dir_all(home.join("Dropbox")).unwrap();
        let out = find(&home);
        std::fs::remove_dir_all(&home).unwrap();
        assert!(out.contains("\"label\":\"Dropbox\""));
        assert!(!out.contains("\"label\":\"Google Drive\""));
    }
}
