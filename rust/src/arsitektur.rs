//! Membaca header PE sebuah .exe: 32-bit atau 64-bit.
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

pub fn run(exe: &Path) -> io::Result<String> {
    let mut f = File::open(exe)?;
    let mut dos = [0u8; 64];
    f.read_exact(&mut dos)?;
    let bukan = || io::Error::new(io::ErrorKind::InvalidData, "bukan program Windows");
    if &dos[..2] != b"MZ" {
        return Err(bukan());
    }
    let posisi = u32::from_le_bytes([dos[60], dos[61], dos[62], dos[63]]);
    f.seek(SeekFrom::Start(u64::from(posisi)))?;
    let mut pe = [0u8; 6];
    f.read_exact(&mut pe)?;
    if &pe[..4] != b"PE\0\0" {
        return Err(bukan());
    }
    Ok(match u16::from_le_bytes([pe[4], pe[5]]) {
        0x014c => "Game 32-bit (x86).",
        0x8664 => "Game 64-bit (x64).",
        0xaa64 => "Game 64-bit (ARM64).",
        _ => "Jenis prosesor tidak dikenal.",
    }
    .to_string())
}
