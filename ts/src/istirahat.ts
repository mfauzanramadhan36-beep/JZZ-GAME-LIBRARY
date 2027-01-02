// Pengingat istirahat saat bermain (dipisah dari main.js)
interface Deps {
  menit(): number;
  notifikasi(title: string, body: string): void;
}

export function create(d: Deps) {
  let timer: ReturnType<typeof setInterval> | null = null;

  function stopBreak(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function startBreak(name: string): void {
    stopBreak();
    const min = d.menit();
    if (!min) return;
    const mulai = Date.now();
    timer = setInterval(() => {
      const m = Math.round((Date.now() - mulai) / 60000);
      d.notifikasi('Waktunya istirahat sebentar', `Kamu sudah bermain ${name} sekitar ${m} menit.`);
    }, min * 60000);
  }

  return { startBreak, stopBreak };
}
