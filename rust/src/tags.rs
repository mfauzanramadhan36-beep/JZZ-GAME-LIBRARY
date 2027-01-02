//! Pembaca judul, artis, album, lirik, dan sampul lagu: MP3 (ID3v1/v2), FLAC, M4A.
//! Pindahan dari app/music.js. Berkas rusak tidak boleh membuat program berhenti, jadi semua potongan memakai get().

use serde_json::{json, Map, Value};
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

const MB: u64 = 1_048_576;

#[derive(Default)]
pub struct Tags {
    title: Option<String>,
    artist: Option<String>,
    album_artist: Option<String>,
    album: Option<String>,
    lyrics: Option<String>,
    art: Option<Vec<u8>>,
}

fn read_at(f: &mut File, pos: u64, len: u64) -> Vec<u8> {
    let mut out = Vec::new();
    if f.seek(SeekFrom::Start(pos)).is_ok() {
        let _ = f.take(len).read_to_end(&mut out);
    }
    out
}

/// Angka big-endian; `bits` 7 untuk format "syncsafe" milik ID3.
fn num(b: &[u8], p: usize, len: usize, bits: u32) -> Option<usize> {
    let part = b.get(p..p.checked_add(len)?)?;
    let mask = (1u16 << bits) - 1;
    Some(part.iter().fold(0, |n, &c| (n << bits) | (u16::from(c) & mask) as usize))
}

fn le32(b: &[u8], p: usize) -> Option<usize> {
    Some(u32::from_le_bytes(b.get(p..p + 4)?.try_into().ok()?) as usize)
}

fn latin1(b: &[u8]) -> String {
    b.iter().map(|&c| c as char).collect()
}

fn utf8(b: &[u8]) -> String {
    String::from_utf8_lossy(b).trim().to_string()
}

/// Teks ID3: 0 = Latin-1, 1 = UTF-16 (BOM), 2 = UTF-16BE, 3 = UTF-8.
fn decode(b: &[u8], enc: u8) -> String {
    let text = match enc {
        1 | 2 => {
            let (body, big) = match b {
                [0xFE, 0xFF, rest @ ..] => (rest, true),
                [0xFF, 0xFE, rest @ ..] => (rest, false),
                _ => (b, enc == 2),
            };
            let units: Vec<u16> = body
                .chunks_exact(2)
                .map(|c| if big { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) })
                .collect();
            String::from_utf16_lossy(&units)
        }
        3 => String::from_utf8_lossy(b).into_owned(),
        _ => latin1(b),
    };
    text.split('\0').map(str::trim).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ")
}

/// Melewati teks berakhiran nol (keterangan gambar atau lirik).
fn skip_term(b: &[u8], mut p: usize, enc: u8) -> usize {
    if enc == 1 || enc == 2 {
        while p + 1 < b.len() && !(b[p] == 0 && b[p + 1] == 0) {
            p += 2;
        }
        return p + 2;
    }
    while p < b.len() && b[p] != 0 {
        p += 1;
    }
    p + 1
}

fn id3v2(f: &mut File) -> Option<Tags> {
    let head = read_at(f, 0, 10);
    if head.len() < 10 || &head[..3] != b"ID3" {
        return None;
    }
    let (ver, flags) = (head[3], head[5]);
    let body = read_at(f, 10, (num(&head, 6, 4, 7)? as u64).min(16 * MB));
    let mut p = 0;
    if flags & 0x40 != 0 && ver >= 3 && body.len() > 4 {
        p = if ver == 4 { num(&body, 0, 4, 7)? } else { num(&body, 0, 4, 8)? + 4 };
    }
    let (id_len, head_len) = if ver == 2 { (3, 6) } else { (4, 10) };
    let mut tags = Tags::default();
    let mut art_type = None;
    while p + head_len <= body.len() {
        let id = &body[p..p + id_len];
        if !id.iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
            break;
        }
        let size = match ver {
            2 => num(&body, p + 3, 3, 8)?,
            4 => num(&body, p + 4, 4, 7)?,
            _ => num(&body, p + 4, 4, 8)?,
        };
        let start = p + head_len;
        if size == 0 || size > body.len() - start {
            break;
        }
        let frame = &body[start..start + size];
        let text = || Some(decode(&frame[1..], frame[0]));
        match id {
            b"TIT2" | b"TT2" => tags.title = text(),
            b"TPE1" | b"TP1" => tags.artist = text(),
            b"TPE2" | b"TP2" if tags.album_artist.is_none() => tags.album_artist = text(),
            b"TALB" | b"TAL" => tags.album = text(),
            b"USLT" | b"ULT" if tags.lyrics.is_none() && frame.len() > 5 => {
                let q = skip_term(frame, 4, frame[0]);
                let lyrics = decode(frame.get(q..).unwrap_or_default(), frame[0]);
                tags.lyrics = Some(lyrics).filter(|s| !s.is_empty());
            }
            b"APIC" | b"PIC" => {
                let (q, kind) = if id == b"PIC" {
                    (5, frame.get(4).copied())
                } else {
                    let end = frame.iter().skip(1).position(|&c| c == 0).map_or(frame.len(), |i| i + 1);
                    (end + 2, frame.get(end + 1).copied())
                };
                let data = frame.get(skip_term(frame, q, frame[0])..).unwrap_or_default();
                // sampul depan (jenis 3) didahulukan
                if data.len() > 64 && (art_type.is_none() || (kind == Some(3) && art_type != Some(Some(3)))) {
                    tags.art = Some(data.to_vec());
                    art_type = Some(kind);
                }
            }
            _ => {}
        }
        p = start + size;
    }
    Some(tags)
}

fn id3v1(f: &mut File, size: u64) -> Option<Tags> {
    let b = read_at(f, size.checked_sub(128)?, 128);
    if b.len() < 128 || &b[..3] != b"TAG" {
        return None;
    }
    let field = |a: usize, z: usize| Some(latin1(b[a..z].split(|&c| c == 0).next().unwrap_or_default()).trim().to_string());
    Some(Tags { title: field(3, 33), artist: field(33, 63), album: field(63, 93), ..Tags::default() })
}

fn vorbis(b: &[u8], tags: &mut Tags) -> Option<()> {
    let mut p = le32(b, 0)?.checked_add(4)?;
    let count = le32(b, p)?;
    p += 4;
    for _ in 0..count {
        let len = le32(b, p)?;
        p += 4;
        let line = String::from_utf8_lossy(b.get(p..p.checked_add(len)?)?).into_owned();
        p += len;
        let Some((key, value)) = line.split_once('=') else { continue };
        let value = value.trim().to_string();
        match key.to_uppercase().as_str() {
            "TITLE" => tags.title = Some(value),
            "ARTIST" => {
                tags.artist = Some(match tags.artist.take() {
                    Some(old) if !old.is_empty() => format!("{old}, {value}"),
                    _ => value,
                })
            }
            "ALBUM" => tags.album = Some(value),
            "ALBUMARTIST" if tags.album_artist.is_none() => tags.album_artist = Some(value),
            "LYRICS" | "UNSYNCEDLYRICS" | "UNSYNCED LYRICS" if !value.is_empty() => tags.lyrics = Some(value),
            _ => {}
        }
    }
    Some(())
}

fn picture(b: &[u8]) -> Option<Vec<u8>> {
    let mut p = 8usize.checked_add(num(b, 4, 4, 8)?)?;
    p = p.checked_add(20 + num(b, p, 4, 8)?)?;
    let len = num(b, p, 4, 8)?;
    b.get(p + 4..(p + 4).checked_add(len)?).filter(|d| d.len() > 64).map(<[u8]>::to_vec)
}

fn flac(f: &mut File) -> Option<Tags> {
    if read_at(f, 0, 4) != b"fLaC" {
        return None;
    }
    let mut tags = Tags::default();
    let mut pos = 4;
    for _ in 0..64 {
        let head = read_at(f, pos, 4);
        if head.len() < 4 {
            break;
        }
        let len = num(&head, 1, 3, 8)? as u64;
        pos += 4;
        match head[0] & 0x7f {
            4 if len < 4 * MB => {
                vorbis(&read_at(f, pos, len), &mut tags);
            }
            6 if len < 16 * MB && tags.art.is_none() => tags.art = picture(&read_at(f, pos, len)),
            _ => {}
        }
        pos += len;
        if head[0] & 0x80 != 0 {
            break;
        }
    }
    Some(tags)
}

/// Daftar kotak MP4 di dalam satu potongan data: (jenis, isi).
fn boxes(mut b: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    std::iter::from_fn(move || {
        let size = num(b, 0, 4, 8)?;
        if size < 8 || b.len() < 8 {
            return None;
        }
        let end = size.min(b.len());
        let item = (&b[4..8], &b[8..end]);
        b = &b[end..];
        Some(item)
    })
}

fn find<'a>(b: &'a [u8], kind: &[u8]) -> Option<&'a [u8]> {
    boxes(b).find(|x| x.0 == kind).map(|x| x.1)
}

fn moov(data: &[u8]) -> Option<Tags> {
    let mut meta = find(find(data, b"udta")?, b"meta")?;
    if meta.get(4..8) != Some(&b"hdlr"[..]) {
        meta = meta.get(4..)?;
    }
    let mut tags = Tags::default();
    for (kind, item) in boxes(find(meta, b"ilst")?) {
        let Some(value) = find(item, b"data").and_then(|d| d.get(8..)).filter(|v| !v.is_empty()) else { continue };
        match kind {
            b"\xa9nam" => tags.title = Some(utf8(value)),
            b"\xa9ART" => tags.artist = Some(utf8(value)),
            b"aART" if tags.album_artist.is_none() => tags.album_artist = Some(utf8(value)),
            b"\xa9alb" => tags.album = Some(utf8(value)),
            b"\xa9lyr" => tags.lyrics = Some(utf8(value)),
            b"covr" if value.len() > 64 => tags.art = Some(value.to_vec()),
            _ => {}
        }
    }
    Some(tags)
}

fn mp4(f: &mut File, size: u64) -> Option<Tags> {
    let mut pos = 0u64;
    for _ in 0..300 {
        if pos.checked_add(8)? > size {
            break;
        }
        let head = read_at(f, pos, 16);
        let mut len = num(&head, 0, 4, 8)? as u64;
        let mut head_len = 8;
        if len == 1 {
            len = u64::from_be_bytes(head.get(8..16)?.try_into().ok()?);
            head_len = 16;
        } else if len == 0 {
            len = size - pos;
        }
        if len < head_len {
            break;
        }
        if head.get(4..8)? == b"moov" && len < 64 * MB {
            return moov(&read_at(f, pos + head_len, len - head_len));
        }
        pos = pos.checked_add(len)?;
    }
    None
}

/// cover.jpg / folder.jpg di folder yang sama.
fn folder_art(dir: &Path) -> Option<Vec<u8>> {
    let names: Vec<_> = fs::read_dir(dir).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    for base in ["cover", "folder", "front", "album", "albumart", "albumartsmall"] {
        let hit = names.iter().find(|n| {
            let n = n.to_lowercase();
            n.starts_with(&format!("{base}.")) && [".jpg", ".jpeg", ".png"].iter().any(|e| n.ends_with(e))
        });
        let Some(path) = hit.map(|n| dir.join(n)) else { continue };
        if fs::metadata(&path).is_ok_and(|m| m.len() < 12 * MB) {
            return fs::read(path).ok();
        }
    }
    None
}

pub fn read(path: &Path) -> io::Result<Tags> {
    let mut f = File::open(path)?;
    let size = f.metadata()?.len();
    let ext = path.extension().map_or_else(String::new, |e| e.to_string_lossy().to_lowercase());
    let mut found = match ext.as_str() {
        "flac" => flac(&mut f),
        "m4a" | "mp4" => mp4(&mut f, size),
        _ => None,
    };
    found = found.or_else(|| id3v2(&mut f));
    if found.is_none() && ext == "mp3" {
        found = id3v1(&mut f, size);
    }
    let mut tags = found.unwrap_or_default();
    if tags.artist.as_deref().unwrap_or("").is_empty() && tags.album_artist.is_some() {
        tags.artist = tags.album_artist.clone();
    }
    if tags.art.is_none() {
        tags.art = path.parent().and_then(folder_art);
    }
    Ok(tags)
}

fn base64(data: &[u8]) -> String {
    const SET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for c in data.chunks(3) {
        let n = c.iter().enumerate().fold(0u32, |n, (i, &b)| n | u32::from(b) << (16 - 8 * i));
        for i in 0..4 {
            out.push(if i <= c.len() { SET[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

pub fn run(path: &Path) -> io::Result<String> {
    let t = read(path)?;
    let mut out = Map::new();
    for (key, value) in [("title", t.title), ("artist", t.artist), ("albumArtist", t.album_artist), ("album", t.album), ("lyrics", t.lyrics)] {
        if let Some(v) = value {
            out.insert(key.into(), json!(v));
        }
    }
    let (artist, title) = crate::filename::parse(path);
    out.insert("fileArtist".into(), json!(artist));
    out.insert("fileTitle".into(), json!(title));
    if let Some(art) = t.art {
        out.insert("art".into(), json!(base64(&art)));
    }
    Ok(Value::Object(out).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_base64() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
    }

    #[test]
    fn decodes_id3_text() {
        assert_eq!(decode(b"A\0B\0", 3), "A, B");
        assert_eq!(decode(&[0xFF, 0xFE, b'H', 0, b'i', 0], 1), "Hi");
        assert_eq!(decode(&[0, b'H', 0, b'i'], 2), "Hi");
    }
}

/// Banyak lagu sekaligus: satu alamat per baris masuk, satu baris JSON keluar, urutannya sama.
pub fn batch(input: impl io::BufRead) -> String {
    input
        .lines()
        .map_while(Result::ok)
        .map(|line| run(Path::new(&line)).unwrap_or_else(|_| "{}".into()) + "\n")
        .collect()
}
