//! Penghitung ukuran folder dengan beberapa thread.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex};
use std::thread;

/// Antrean folder yang dipakai bersama oleh semua thread.
struct Queue {
    dirs: Vec<PathBuf>,
    busy: usize, // thread yang sedang membaca folder
}

struct Scan {
    queue: Mutex<Queue>,
    wake: Condvar,
    bytes: AtomicU64,
    files: AtomicU64,
    stop: AtomicBool,
    limit: u64,
}

impl Scan {
    fn worker(&self) {
        loop {
            let dir = {
                let mut q = self.queue.lock().unwrap();
                loop {
                    if let Some(d) = q.dirs.pop() {
                        q.busy += 1;
                        break d;
                    }
                    if q.busy == 0 {
                        return; // tidak ada pekerjaan lagi
                    }
                    q = self.wake.wait(q).unwrap();
                }
            };
            let found = self.read(&dir);
            let mut q = self.queue.lock().unwrap();
            q.dirs.extend(found);
            q.busy -= 1;
            self.wake.notify_all();
        }
    }

    /// Menjumlahkan berkas di satu folder dan mengembalikan subfoldernya.
    fn read(&self, dir: &PathBuf) -> Vec<PathBuf> {
        let mut subdirs = Vec::new();
        if self.stop.load(Ordering::Relaxed) {
            return subdirs;
        }
        let Ok(list) = fs::read_dir(dir) else { return subdirs };
        for entry in list.flatten() {
            // file_type() tidak mengikuti pintasan/junction
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                subdirs.push(entry.path());
            } else if kind.is_file() {
                if self.files.fetch_add(1, Ordering::Relaxed) >= self.limit {
                    self.files.fetch_sub(1, Ordering::Relaxed);
                    self.stop.store(true, Ordering::Relaxed);
                    break;
                }
                // Di Windows, ukuran sudah ikut terbaca bersama daftar folder
                if let Ok(meta) = entry.metadata() {
                    self.bytes.fetch_add(meta.len(), Ordering::Relaxed);
                }
            }
        }
        subdirs
    }
}

/// Mengembalikan teks JSON, atau pesan galat kalau folder utama tidak bisa dibaca.
pub fn run(root: PathBuf, limit: u64) -> Result<String, std::io::Error> {
    fs::read_dir(&root)?;
    let scan = Scan {
        queue: Mutex::new(Queue { dirs: vec![root], busy: 0 }),
        wake: Condvar::new(),
        bytes: AtomicU64::new(0),
        files: AtomicU64::new(0),
        stop: AtomicBool::new(false),
        limit,
    };
    let threads = thread::available_parallelism().map_or(4, |n| n.get()).clamp(2, 8);
    thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| scan.worker());
        }
    });

    Ok(format!(
        "{{\"bytes\":{},\"files\":{},\"partial\":{}}}",
        scan.bytes.into_inner(),
        scan.files.into_inner(),
        scan.stop.into_inner()
    ))
}
