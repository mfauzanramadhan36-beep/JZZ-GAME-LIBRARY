"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Perintah suara: pengenal ucapan bawaan Windows (System.Speech), offline
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const VC_PS = String.raw `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Say($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
try { Add-Type -AssemblyName System.Speech } catch { Say 'ERR nospeech'; exit 1 }
$infos = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if ($infos.Count -eq 0) { Say 'ERR norecognizer'; exit 1 }
$pick = $null
foreach ($i in $infos) { if ($i.Culture.Name -eq 'id-ID') { $pick = $i; break } }
if (-not $pick) { foreach ($i in $infos) { if ($i.Culture.Name -like 'en-*') { $pick = $i; break } } }
if (-not $pick) { $pick = $infos[0] }
try {
  $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine($pick)
  $eng.SetInputToDefaultAudioDevice()
} catch { Say 'ERR nomic'; exit 1 }
$eng.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
$eng.BabbleTimeout = [TimeSpan]::FromSeconds(6)
$eng.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(1000)
$eng.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1500)
# Bawaan Windows: hasil dengan keyakinan di bawah 60 langsung dibuang (terasa seperti "tidak terdengar"). Diturunkan; keyakinan rendah ditangani aplikasi (minta konfirmasi).
try { $eng.UpdateRecognizerSetting('CFGConfidenceRejectionThreshold', 15) } catch { }
Say ('READY ' + $pick.Culture.Name)
$rs = [string][char]30
$us = [string][char]31
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $sp = $line.IndexOf(' ')
  if ($sp -gt 0) { $cmd = $line.Substring(0, $sp); $arg = $line.Substring($sp + 1) } else { $cmd = $line; $arg = '' }
  try {
    if ($cmd -eq 'LOAD') {
      $text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($arg))
      $eng.UnloadAllGrammars()
      $ok = 0
      foreach ($grp in $text.Split($rs)) {
        try {
          $ch = New-Object System.Speech.Recognition.Choices
          foreach ($p in $grp.Split($us)) { if ($p.Trim().Length -gt 0) { $ch.Add([string]$p) } }
          $gb = New-Object System.Speech.Recognition.GrammarBuilder
          $gb.Culture = $pick.Culture
          $gb.Append($ch)
          $gr = New-Object System.Speech.Recognition.Grammar($gb)
          try { $gr.Priority = 20 } catch { }
          $eng.LoadGrammar($gr)
          $ok++
        } catch { }
      }
      Say ('LOADED ' + $ok)
    } elseif ($cmd -eq 'LISTEN') {
      try { $eng.SetInputToDefaultAudioDevice() } catch { Say 'ERR nomic'; continue }   # ikut mikrofon default yang sekarang (bisa berganti sejak proses dimulai)
      Say 'LISTENING'
      $r = $eng.Recognize()
      if ($r -eq $null) { Say 'NONE' } else {
        $inv = [System.Globalization.CultureInfo]::InvariantCulture
        $alts = ''
        try { foreach ($a in ($r.Alternates | Select-Object -First 4)) { $alts += $us + $a.Confidence.ToString('0.00', $inv) + '|' + $a.Text } } catch { }
        Say ('HEARD ' + $r.Confidence.ToString('0.00', $inv) + ' ' + $r.Text + $alts)
      }
    } elseif ($cmd -eq 'QUIT') { break }
  } catch { Say ('ERR ' + $_.Exception.Message.Replace([string][char]10, ' ')) }
}
`;
let vc = null, vcQ = [], vcSig = '', vcCulture = '';
const vcKill = () => { const c = vc; vc = null; vcSig = ''; if (c) {
    try {
        c.kill();
    }
    catch { }
} };
const vcErr = (r) => {
    if (/nospeech/.test(r))
        return 'Komponen pengenal suara Windows tidak ditemukan.';
    if (/norecognizer/.test(r))
        return 'Windows belum punya pengenal ucapan. Pasang lewat Pengaturan Windows > Waktu & Bahasa > Ucapan.';
    if (/nomic/.test(r))
        return 'Mikrofon tidak ditemukan, atau akses mikrofon untuk aplikasi desktop dimatikan (Pengaturan Windows > Privasi > Mikrofon).';
    if (/GONE/.test(r))
        return 'Pengenal suara berhenti. Coba lagi.';
    if (/timeout/.test(r))
        return 'Pengenal suara tidak merespons. Coba lagi.';
    return 'Pengenal suara gagal: ' + String(r).replace(/^ERR /, '').slice(0, 120);
};
function vcAsk(cmd, re, ms, on) {
    return new Promise(res => {
        const it = { re, res, on, t: setTimeout(() => { vcQ = vcQ.filter(x => x !== it); res('ERR timeout'); }, ms) };
        vcQ.push(it);
        if (cmd && vc) {
            try {
                vc.stdin.write(cmd + '\n');
            }
            catch { }
        }
    });
}
function vcFeed(line) {
    line = line.replace(/\r$/, '');
    if (!line)
        return;
    const it = vcQ[0];
    if (!it)
        return;
    if (it.on && /^LISTENING/.test(line)) {
        try {
            it.on();
        }
        catch { }
        return;
    } // mesin sudah mulai menangkap suara
    if (/^ERR /.test(line) || it.re.test(line)) {
        clearTimeout(it.t);
        vcQ.shift();
        it.res(line);
    }
}
async function vcEnsure(dir) {
    if (vc)
        return null;
    if (process.platform !== 'win32')
        return 'Perintah suara hanya tersedia di Windows.';
    const f = path.join(dir, 'voice.ps1');
    try {
        fs.writeFileSync(f, VC_PS);
    }
    catch {
        return 'Skrip suara tidak bisa dibuat.';
    }
    vcQ = [];
    let c;
    try {
        c = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    }
    catch {
        return 'Pengenal suara tidak bisa dijalankan.';
    }
    vc = c;
    let buf = '';
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => { buf += d; let k; while ((k = buf.indexOf('\n')) >= 0) {
        vcFeed(buf.slice(0, k));
        buf = buf.slice(k + 1);
    } });
    c.stdin.on('error', () => { });
    const gone = () => { if (vc === c) {
        vc = null;
        vcSig = '';
    } for (const it of vcQ.splice(0)) {
        clearTimeout(it.t);
        it.res('GONE');
    } };
    c.on('close', gone);
    c.on('error', gone);
    const r = await vcAsk('', /^READY /, 25000);
    if (/^READY /.test(r)) {
        vcCulture = r.slice(6).trim();
        return null;
    }
    vcKill();
    return vcErr(r);
}
// Permintaan suara dijalankan satu per satu (persiapan dan mendengarkan tidak boleh saling menyela)
let vcLock = Promise.resolve(), vcListening = false, vcIdle;
const vcSerial = (fn) => { const p = vcLock.then(fn, fn); vcLock = p.catch(() => { }); return p; };
// Pastikan proses suara hidup dan daftar perintah termuat. Mengembalikan teks error, atau null kalau siap.
async function vcPrepare(dir, groups) {
    clearTimeout(vcIdle);
    const e = await vcEnsure(dir);
    if (e)
        return e;
    const payload = (Array.isArray(groups) ? groups : []).map((g) => (Array.isArray(g) ? g : []).map((s) => String(s).replace(/[\u001e\u001f\r\n]/g, ' ').slice(0, 120)).join('\u001f')).join('\u001e');
    if (payload !== vcSig) {
        const r = await vcAsk('LOAD ' + Buffer.from(payload, 'utf8').toString('base64'), /^LOADED /, 40000);
        if (!/^LOADED /.test(r)) {
            if (/timeout/.test(r))
                vcKill();
            return vcErr(r);
        }
        if (/^LOADED 0\b/.test(r))
            return 'Daftar perintah tidak bisa dimuat ke pengenal suara.';
        vcSig = payload;
    }
    return null;
}
function create(dir) {
    const prep = (groups) => vcSerial(async () => { const e = await vcPrepare(dir(), groups); return e ? { error: e } : { ok: true }; });
    const listen = (groups, onStart) => vcSerial(async () => {
        const e = await vcPrepare(dir(), groups);
        if (e)
            return { error: e };
        vcListening = true;
        const r = await vcAsk('LISTEN', /^(HEARD |NONE)/, 28000, onStart);
        vcListening = false;
        if (/timeout/.test(r)) {
            vcKill();
            return { error: vcErr(r) };
        } // jawaban terlambat bisa tertukar dengan permintaan berikutnya: mulai bersih
        if (/^NONE/.test(r))
            return { none: true };
        const m = /^HEARD (\d+(?:\.\d+)?) (.*)$/.exec(r);
        if (!m)
            return { error: vcErr(r) };
        const parts = m[2].split('\u001f');
        const alts = parts.slice(1).map(s => { const k = s.indexOf('|'); return k > 0 ? { conf: +s.slice(0, k), text: s.slice(k + 1) } : null; }).filter(Boolean);
        return { conf: +m[1], text: parts[0], alts, culture: vcCulture };
    });
    // Panel ditutup: kalau sedang mendengarkan, hentikan; kalau tidak, biarkan proses hangat sebentar supaya pembukaan berikutnya cepat
    const stop = () => {
        if (vcListening) {
            vcListening = false;
            vcKill();
            return;
        }
        clearTimeout(vcIdle);
        vcIdle = setTimeout(vcKill, 150000);
    };
    return { prep, listen, stop, kill: vcKill };
}
module.exports = { create };
