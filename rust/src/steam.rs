//! Membaca daftar game Steam yang sudah terpasang (libraryfolders.vdf dan appmanifest_*.acf).

use regex::RegexBuilder;
use std::collections::HashSet;
use std::fs;
use std::iter::Peekable;
use std::path::{Path, PathBuf};
use std::str::Chars;

/// Format VDF milik Valve: pasangan "kunci" "nilai" atau "kunci" { ... }.
pub(crate) enum Value {
    Text(String),
    Block(Vec<(String, Value)>),
}

impl Value {
    pub(crate) fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Block(items) => items.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            Value::Text(_) => None,
        }
    }
    pub(crate) fn text(&self) -> &str {
        match self {
            Value::Text(t) => t,
            Value::Block(_) => "",
        }
    }
}

enum Token {
    Open,
    Close,
    Word(String),
}

fn next_token(it: &mut Peekable<Chars>) -> Option<Token> {
    loop {
        match it.next()? {
            '{' => return Some(Token::Open),
            '}' => return Some(Token::Close),
            '"' => {
                let mut s = String::new();
                while let Some(c) = it.next() {
                    match c {
                        '"' => break,
                        '\\' => s.push(match it.next()? {
                            'n' => '\n',
                            't' => '\t',
                            other => other,
                        }),
                        other => s.push(other),
                    }
                }
                return Some(Token::Word(s));
            }
            '/' if it.peek() == Some(&'/') => while it.next().is_some_and(|c| c != '\n') {},
            _ => {}
        }
    }
}

fn parse_block(it: &mut Peekable<Chars>, depth: u32) -> Value {
    let mut items = Vec::new();
    while let Some(Token::Word(key)) = next_token(it) {
        match next_token(it) {
            Some(Token::Word(v)) => items.push((key, Value::Text(v))),
            Some(Token::Open) if depth < 32 => items.push((key, parse_block(it, depth + 1))),
            _ => break,
        }
    }
    Value::Block(items)
}

pub(crate) fn read_vdf(path: &Path) -> Option<Value> {
    let text = fs::read_to_string(path).ok()?;
    Some(parse_block(&mut text.chars().peekable(), 0))
}

fn is_number(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

/// Semua folder steamapps (library bisa tersebar di beberapa drive).
fn libraries(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.join("steamapps")];
    let Some(vdf) = read_vdf(&root.join("steamapps").join("libraryfolders.vdf")) else { return libs };
    if let Some(Value::Block(folders)) = vdf.get("libraryfolders") {
        for (_, v) in folders.iter().filter(|(k, _)| is_number(k)) {
            // format lama: nilainya langsung jalur; format baru: blok berisi "path"
            let path = v.get("path").map_or(v.text(), Value::text);
            let dir = Path::new(path).join("steamapps");
            if !path.is_empty() && !libs.contains(&dir) {
                libs.push(dir);
            }
        }
    }
    libs
}

/// Baris "appid<TAB>nama<TAB>folder" untuk tiap game yang selesai terpasang.
pub fn games(root: &Path, not_game: &str, not_game_ids: &str) -> Result<String, regex::Error> {
    let not_game = RegexBuilder::new(not_game).case_insensitive(true).build()?;
    let mut seen = HashSet::new();
    let mut out = String::new();
    for lib in libraries(root) {
        let Ok(list) = fs::read_dir(&lib) else { continue };
        let mut files: Vec<PathBuf> = list
            .flatten()
            .filter(|e| {
                let n = e.file_name().to_string_lossy().to_ascii_lowercase();
                n.strip_prefix("appmanifest_").and_then(|r| r.strip_suffix(".acf")).is_some_and(is_number)
            })
            .map(|e| e.path())
            .collect();
        files.sort();
        for file in files {
            let Some(vdf) = read_vdf(&file) else { continue };
            let Some(state) = vdf.get("AppState") else { continue };
            let field = |k| state.get(k).map_or("", Value::text);
            let (id, name, install) = (field("appid"), field("name"), field("installdir"));
            // bit 4 = FullyInstalled
            let installed = field("StateFlags").parse::<u32>().is_ok_and(|f| f & 4 != 0);
            if !is_number(id) || name.is_empty() || install.is_empty() || !installed || seen.contains(id) {
                continue;
            }
            if not_game_ids.split(',').any(|x| x == id) || not_game.is_match(name) {
                continue;
            }
            let dir = lib.join("common").join(install);
            if dir.exists() {
                seen.insert(id.to_owned());
                out.push_str(&format!("{id}\t{name}\t{}\n", dir.to_string_lossy()));
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn membaca_blok_dan_garis_miring() {
        let v = parse_block(&mut r#""a" { "Path" "D:\\Steam" // catatan
        }"#.chars().peekable(), 0);
        assert_eq!(v.get("a").and_then(|a| a.get("path")).map(Value::text), Some(r"D:\Steam"));
    }
}
