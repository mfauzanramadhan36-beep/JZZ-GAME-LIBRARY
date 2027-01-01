//! Judul dan artis dari nama berkas, mis. "03. Artis - Judul.mp3". Dipindah dari titleFromName (music.js).
use regex::Regex;
use std::path::Path;
use std::sync::LazyLock;

static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,3}\s*[.\-)]\s*").unwrap());
static SPLIT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.+?)\s+-\s+(.+)$").unwrap());

/// Mengembalikan (artis, judul). Artis kosong bila nama berkas tidak memuat " - ".
pub fn parse(path: &Path) -> (String, String) {
    let stem = path.file_stem().map(|s| s.to_string_lossy().replace('_', " ")).unwrap_or_default();
    let stem = stem.trim();
    let cut = NUMBER.replace(stem, "");
    let name = if cut.trim().is_empty() { stem } else { cut.trim() };
    match SPLIT.captures(name) {
        Some(c) => (c[1].trim().to_string(), c[2].trim().to_string()),
        None => (String::new(), name.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nomor_artis_judul() {
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert_eq!(parse(Path::new("03. Sheila_On 7 - Dan.mp3")), pair("Sheila On 7", "Dan"));
        assert_eq!(parse(Path::new("Laskar Pelangi.flac")), pair("", "Laskar Pelangi"));
        assert_eq!(parse(Path::new("12 - .mp3")), pair("", "12 -"));
    }
}
