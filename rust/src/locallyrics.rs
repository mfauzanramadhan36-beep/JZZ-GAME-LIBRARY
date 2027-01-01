//! Lirik lokal: berkas pilihan pengguna, lalu nama-yang-sama.lrc, lalu .txt. Dipindah dari findLyrics (main.js).
use serde_json::json;
use std::fs;
use std::path::Path;

/// UTF-8 (dengan atau tanpa BOM), UTF-16 LE/BE; selain itu dibaca sebagai Latin-1.
fn decode(b: &[u8]) -> String {
    let wide = |rest: &[u8], f: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = rest.chunks_exact(2).map(|c| f([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    let text = match b {
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        [0xFF, 0xFE, rest @ ..] => wide(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => wide(rest, u16::from_be_bytes),
        _ => String::from_utf8(b.to_vec()).unwrap_or_else(|_| b.iter().map(|&c| c as char).collect()),
    };
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// JSON {text, name}, atau "null" bila tidak ada berkas lirik yang berisi.
pub fn find(audio: &Path, chosen: &str) -> String {
    let own = (!chosen.is_empty()).then(|| chosen.into());
    let list = own.into_iter().chain([audio.with_extension("lrc"), audio.with_extension("txt")]);
    for file in list {
        let small = fs::metadata(&file).is_ok_and(|m| m.is_file() && m.len() <= 1024 * 1024);
        let Some(bytes) = small.then(|| fs::read(&file).ok()).flatten() else { continue };
        let text = decode(&bytes);
        if !text.trim().is_empty() {
            let name = file.file_name().unwrap_or_default().to_string_lossy();
            return json!({ "text": text, "name": name }).to_string();
        }
    }
    "null".into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn baca_berbagai_pengodean() {
        assert_eq!(decode(b"\xEF\xBB\xBFa\r\nb"), "a\nb");
        assert_eq!(decode(b"\xFF\xFEh\0i\0"), "hi");
        assert_eq!(decode(b"caf\xE9"), "café");
    }
}
