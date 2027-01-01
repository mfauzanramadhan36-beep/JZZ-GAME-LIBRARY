//! Kemungkinan (judul, artis) untuk mencari lirik online, dari tag dan nama berkas.
//! Pindahan dari lyCands di app/main.js.

use regex::{Captures, Regex};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::Path;
use std::sync::LazyLock;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("pola tetap")
}

static BRACKETS: LazyLock<Regex> = LazyLock::new(|| re(r"[\(\[（【][^\)\]）】]*[\)\]）】]"));
static NOISE: LazyLock<Regex> = LazyLock::new(|| {
    re(r"(?i)official|lyric|lirik|video|audio|(?-u:\b)(mv|hd|hq)(?-u:\b)|4k|remaster|karaoke|visualizer|live|full|terjemahan|explicit|clean|mp3|download|slowed|reverb|sped|bass|ost(?-u:\b)")
});
static NUMBER: LazyLock<Regex> = LazyLock::new(|| re(r"^\s*[0-9]{1,3}\s*[.\-)]\s+"));
static TOPIC: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)\s*-\s*topic\s*$"));
static SPACES: LazyLock<Regex> = LazyLock::new(|| re(r"\s{2,}"));
static FEAT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s.*$"));
static SPLIT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)\s*(?:,|&|;|/|\sx\s|feat\.?|ft\.?)\s*"));
static DASH: LazyLock<Regex> = LazyLock::new(|| re(r"^(.{1,80}?)\s+[-–—]\s+(.+)$"));

fn clean(v: &str) -> String {
    let v = BRACKETS.replace_all(v, |m: &Captures| if NOISE.is_match(&m[0]) { " ".to_string() } else { m[0].to_string() });
    let v = NUMBER.replace(&v, "");
    let v = TOPIC.replace(&v, "").replace('_', " ");
    SPACES.replace_all(&v, " ").trim().to_string()
}

fn no_feat(v: &str) -> String {
    FEAT.replace(&clean(v), "").trim().to_string()
}

#[derive(Default)]
struct List {
    seen: HashSet<String>,
    items: Vec<Value>,
}

impl List {
    fn add(&mut self, title: &str, artist: &str) {
        let (title, artist) = (clean(title), clean(artist));
        if !title.is_empty() && self.seen.insert(format!("{artist}|{title}").to_lowercase()) {
            self.items.push(json!({ "title": title, "artist": artist }));
        }
    }
}

pub fn candidates(path: &Path, name: &str, artist: &str) -> String {
    let file = path.file_stem().map_or_else(String::new, |s| s.to_string_lossy().into_owned());
    let mut list = List::default();
    list.add(name, artist);
    list.add(&no_feat(name), &no_feat(artist));
    let first = SPLIT.split(artist).next().unwrap_or("");
    if !first.is_empty() && first != artist {
        list.add(name, first);
        list.add(&no_feat(name), first);
    }
    // "Artis - Judul" atau "Judul - Artis"
    for source in [clean(name), clean(&file)] {
        if let Some(m) = DASH.captures(&source) {
            list.add(&m[2], &m[1]);
            list.add(&m[1], &m[2]);
        }
    }
    list.add(name, "");
    list.add(&file, "");
    list.items.truncate(7);
    Value::Array(list.items).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_titles() {
        assert_eq!(clean("01. Lagu_Ku (Official Video)"), "Lagu Ku");
        assert_eq!(clean("Lagu (Versi Kedua)"), "Lagu (Versi Kedua)");
        assert_eq!(no_feat("Lagu feat. Teman"), "Lagu");
    }
}
