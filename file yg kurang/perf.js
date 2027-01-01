"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// JZZ Performance: pemantau CPU, RAM, GPU, kipas, dan disk
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const { lhmWalk, lhmNum, lhmPick } = require('./lhm'); // ts/src/lhm.ts
const PS_SCRIPT = String.raw `$ErrorActionPreference = 'SilentlyContinue'
$static = @{}
# Registry BIOS sering lebih lengkap daripada CIM pada laptop OEM.
$reg = Get-ItemProperty 'HKLM:\HARDWARE\DESCRIPTION\System\BIOS'
$cs = Get-CimInstance Win32_ComputerSystem
$bios = Get-CimInstance Win32_BIOS
$bb = Get-CimInstance Win32_BaseBoard
$product = Get-CimInstance Win32_ComputerSystemProduct
$osInfo = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$manufacturer = [string]$cs.Manufacturer
if (-not $manufacturer) { $manufacturer = [string]$reg.SystemManufacturer }
if (-not $manufacturer) { $manufacturer = [string]$product.Vendor }
$model = [string]$cs.Model
if (-not $model -or $model -match 'System Product Name|To be filled|Default string|Not specified|OEM') { $model = [string]$reg.SystemProductName }
if (-not $model -or $model -match 'System Product Name|To be filled|Default string|Not specified|OEM') { $model = [string]$product.Name }
$board = [string]$bb.Product
if (-not $board -or $board -match 'To be filled|Default string|Not specified') { $board = [string]$reg.BaseBoardProduct }
# Deteksi GPU: CIM, perangkat Plug-and-Play, lalu nvidia-smi dari lokasi driver standar.
$gpuName = ''; $gpuDriver = ''
$v = @(Get-CimInstance Win32_VideoController)
$pn = @(Get-PnpDevice -Class Display -Status OK)
$gpuCandidates = @($v | ForEach-Object { [pscustomobject]@{ Name=[string]$_.Name; Driver=[string]$_.DriverVersion; Ram=[int64]$_.AdapterRAM } })
foreach ($d in $pn) { if ($d.FriendlyName -and -not ($gpuCandidates | Where-Object { $_.Name -eq $d.FriendlyName })) { $gpuCandidates += [pscustomobject]@{ Name=[string]$d.FriendlyName; Driver=''; Ram=0 } } }
$gpu = $gpuCandidates | Sort-Object @{Expression={ if ($_.Name -match 'NVIDIA|GeForce|RTX|GTX|Radeon RX|AMD Radeon.*(6|7|8)') { 0 } elseif ($_.Name -match 'Intel|UHD|Iris|Radeon Graphics') { 2 } else { 1 } }}, @{Expression={ $_.Ram }; Descending=$true} | Select-Object -First 1
if ($gpu) { $gpuName = [string]$gpu.Name; $gpuDriver = [string]$gpu.Driver }
$nvPaths = @((Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue).Source, "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe", "$env:windir\System32\nvidia-smi.exe")
foreach ($np in $nvPaths) { if ($np -and (Test-Path $np)) { $nvInfo = & $np --query-gpu=name,driver_version --format=csv,noheader 2>$null | Select-Object -First 1; if ($nvInfo) { $parts = ([string]$nvInfo).Split(','); $gpuName=$parts[0].Trim(); if ($parts.Count -gt 1) { $gpuDriver=$parts[1].Trim() }; break } } }
# Persentase baterai: .NET Windows PowerStatus, kemudian WMI/ACPI sebagai fallback.
$batPct = $null; $batState = ''; $batName = ''; $batFull = $null; $batDesign = $null
try { Add-Type -AssemblyName System.Windows.Forms; $power = [System.Windows.Forms.SystemInformation]::PowerStatus; if ($power.BatteryChargeStatus -ne 'NoSystemBattery' -and $power.BatteryLifePercent -ge 0) { $batPct = [int][math]::Round($power.BatteryLifePercent * 100); $batState = [string]$power.PowerLineStatus; if ($power.BatteryLifeRemaining -gt 0) { $script:dotnetBatteryMinutes = [int][math]::Round($power.BatteryLifeRemaining / 60) } } } catch {}
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
$batStatus = Get-CimInstance -Namespace root/WMI -ClassName BatteryStatus | Select-Object -First 1
$batFullObj = Get-CimInstance -Namespace root/WMI -ClassName BatteryFullChargedCapacity | Select-Object -First 1
$batStatic = Get-CimInstance -Namespace root/WMI -ClassName BatteryStaticData | Select-Object -First 1
if ($battery) { $batName = [string]$battery.Name; if ($batPct -eq $null -and $battery.EstimatedChargeRemaining -ne $null) { $batPct=[int]$battery.EstimatedChargeRemaining }; if ($battery.BatteryStatus -in @(6,7,8,9)) { $batState='Charging' } elseif ($battery.BatteryStatus -eq 1) { $batState='Discharging' } }
if ($batPct -eq $null -and $batStatus -and $batFullObj -and [double]$batFullObj.FullChargedCapacity -gt 0) { $batPct=[int][math]::Round(([double]$batStatus.RemainingCapacity/[double]$batFullObj.FullChargedCapacity)*100) }
if ($batStatus -and $batStatus.Charging) { $batState='Charging' } elseif ($batStatus -and $batStatus.Discharging) { $batState='Discharging' }
if ($batFullObj) { $batFull=[double]$batFullObj.FullChargedCapacity }; if ($batStatic) { $batDesign=[double]$batStatic.DesignedCapacity }
$static.gpuName=$gpuName; $static.gpuDriver=$gpuDriver
$static.system = @{
  manufacturer=$manufacturer; model=$model; productName=[string]$product.Name; productVendor=[string]$product.Vendor
  boardManufacturer=[string]$bb.Manufacturer; biosVersion=[string]$bios.SMBIOSBIOSVersion; systemType=[string]$cs.SystemType
  bios=([string]$(if($bios.SMBIOSBIOSVersion){$bios.SMBIOSBIOSVersion}else{$reg.BIOSVersion})); board=$board; windows=[string]$osInfo.Caption; windowsVersion=[string]$osInfo.Version
  cpuName=[string]$cpu.Name; ramGB=[math]::Round(($cs.TotalPhysicalMemory/1GB),1)
  gpuName=$gpuName; gpuDriver=$gpuDriver; batteryName=$batName; batteryPercent=$batPct; batteryStatus=$batState
  batteryFullCapacity=$batFull; batteryDesignCapacity=$batDesign
}
$m = Get-CimInstance Win32_PhysicalMemory | Select-Object -First 1
if ($m) { $static.ramMhz=[int]$m.ConfiguredClockSpeed; if (-not $static.ramMhz) { $static.ramMhz=[int]$m.Speed } }
$batteryHistory = @()
while ($true) {
  $o = @{}; foreach ($k in $static.Keys) { $o[$k]=$static[$k] }
  $sysNow = @{}; foreach ($k in $static.system.Keys) { $sysNow[$k]=$static.system[$k] }; $o.system = $sysNow
  $batteryNow = Get-CimInstance Win32_Battery | Select-Object -First 1
  $batteryWmi = Get-CimInstance -Namespace root/WMI -ClassName BatteryStatus | Select-Object -First 1
  $batteryFullNow = Get-CimInstance -Namespace root/WMI -ClassName BatteryFullChargedCapacity | Select-Object -First 1
  $pctNow = $null; $lineNow = ''; $chgFlag = $false
  try { Add-Type -AssemblyName System.Windows.Forms; $pwr=[System.Windows.Forms.SystemInformation]::PowerStatus; $lineNow=[string]$pwr.PowerLineStatus; $chgFlag=([string]$pwr.BatteryChargeStatus -match 'Charging'); if ($pwr.BatteryChargeStatus -ne 'NoSystemBattery' -and $pwr.BatteryLifePercent -ge 0) { $pctNow=[int][math]::Round($pwr.BatteryLifePercent*100) } } catch {}
  if ($pctNow -eq $null -and $batteryNow -and $batteryNow.EstimatedChargeRemaining -ne $null) { $pctNow=[int]$batteryNow.EstimatedChargeRemaining }
  if ($pctNow -eq $null -and $batteryWmi -and $batteryFullNow -and [double]$batteryFullNow.FullChargedCapacity -gt 0) { $pctNow=[int][math]::Round(([double]$batteryWmi.RemainingCapacity/[double]$batteryFullNow.FullChargedCapacity)*100) }
  if ($pctNow -ne $null) {
    $pctNow=[math]::Max(0,[math]::Min(100,$pctNow)); $o.system.batteryPercent=$pctNow
    $stNow=''
    if ($lineNow -eq 'Offline') { $stNow='Discharging' }
    elseif ($batteryWmi -and $batteryWmi.Charging) { $stNow='Charging' }
    elseif ($chgFlag) { $stNow='Charging' }
    elseif ($batteryNow -and $batteryNow.BatteryStatus -in @(6,7,8,9)) { $stNow='Charging' }
    elseif ($lineNow -eq 'Online') { $stNow='PluggedIn' }
    elseif ($batteryWmi -and $batteryWmi.Discharging) { $stNow='Discharging' }
    elseif ($batteryNow -and $batteryNow.BatteryStatus -eq 1) { $stNow='Discharging' }
    else { $stNow=[string]$lineNow }
    $o.system.batteryStatus=$stNow
    $nowSec=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $batteryHistory+= [pscustomobject]@{t=$nowSec;p=$pctNow}; $batteryHistory=@($batteryHistory | Where-Object {$_.t -ge ($nowSec-180)})
    $estimate=''; $isDischargingNow=($o.system.batteryStatus -eq 'Discharging'); $isChargingNow=($o.system.batteryStatus -eq 'Charging')
    if ($isDischargingNow -and $batteryNow -and $batteryNow.EstimatedRunTime -gt 0 -and $batteryNow.EstimatedRunTime -lt 71582788) { $estimate='± '+[int]$batteryNow.EstimatedRunTime+' menit tersisa' }
    elseif ($batteryHistory.Count -ge 2) { $first=$batteryHistory[0];$last=$batteryHistory[-1];$elapsed=[double]($last.t-$first.t);$delta=[double]($last.p-$first.p);if ($elapsed -ge 30 -and [math]::Abs($delta) -ge 1) {$rate=($delta/$elapsed)*3600;if ($isDischargingNow -and $rate -lt -0.05) {$estimate='± '+[int][math]::Round(($pctNow/[math]::Abs($rate))*60)+' menit tersisa'} elseif ($isChargingNow -and $rate -gt 0.05) {$estimate='± '+[int][math]::Round(((100-$pctNow)/$rate)*60)+' menit hingga penuh'}} }
    if (-not $estimate) { $estimate=if($isChargingNow){'Menghitung waktu hingga penuh…'}elseif($isDischargingNow){'Menghitung waktu tersisa…'}elseif($pctNow -ge 99){'Baterai hampir penuh'}elseif($stNow -eq 'PluggedIn'){'Terhubung ke charger'}else{'Estimasi belum cukup data'} }; $o.system.batteryTimeRemaining=$estimate
  } else { $o.system.batteryTimeRemaining='Estimasi tidak tersedia'; $o.system.batteryPercent=$null }
  $s=(Get-Counter '\Processor Information(_Total)\Processor Frequency').CounterSamples;if($s){$o.cpuMhz=[int][math]::Round($s[0].CookedValue)}
  $s=(Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage').CounterSamples;if($s){$o.gpuLoad=[math]::Round(($s|Measure-Object -Property CookedValue -Sum).Sum,1)}
  $s=(Get-Counter '\GPU Adapter Memory(*)\Dedicated Usage').CounterSamples;if($s){$o.gpuMemMB=[int][math]::Round((($s|Measure-Object -Property CookedValue -Sum).Sum)/1MB)}
  $t=Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature;if($t){$valid=@($t|Where-Object {$_.CurrentTemperature -gt 2732 -and $_.CurrentTemperature -lt 3732});if($valid.Count -gt 0){$o.tempC=[math]::Round((($valid|Select-Object -First 1).CurrentTemperature/10)-273.15,1)}}
  foreach ($np in $nvPaths) { if ($np -and (Test-Path $np)) { $nv=& $np --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>$null|Select-Object -First 1;if($nv){$a=([string]$nv).Split(',');if($a.Count -ge 4){$n0=0.0;$n1=0.0;$n2=0.0;$n3=0.0;if([double]::TryParse($a[0].Trim(),[ref]$n0)){$o.gpuLoad=$n0};if([double]::TryParse($a[1].Trim(),[ref]$n1)){$o.gpuMemMB=[int]$n1};if([double]::TryParse($a[2].Trim(),[ref]$n2)){$o.gpuMemTotalMB=[int]$n2};if([double]::TryParse($a[3].Trim(),[ref]$n3)){$o.gpuTempC=$n3}};break} } }
  $json=($o|ConvertTo-Json -Compress); $sb=New-Object System.Text.StringBuilder; foreach ($ch in $json.ToCharArray()) { if ([int]$ch -gt 126) { [void]$sb.Append([string][char]92 + 'u' + ([int]$ch).ToString('x4')) } else { [void]$sb.Append($ch) } }; [Console]::Out.WriteLine($sb.ToString()); Start-Sleep -Seconds 2
}`;
let perfTimer = null, perfPS = null, perfPSData = {};
let perfLHM = null, perfLast = null, perfPrev = null, perfDrives = [], perfN = 0;
function psStart(dir) {
    if (perfPS || process.platform !== 'win32')
        return;
    try {
        const f = path.join(dir, 'perf.ps1');
        fs.writeFileSync(f, '\ufeff' + PS_SCRIPT);
        perfPS = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
        let buf = '';
        perfPS.stdout.on('data', (d) => {
            buf += d.toString();
            let k;
            while ((k = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, k).trim();
                buf = buf.slice(k + 1);
                if (line.startsWith('{')) {
                    try {
                        perfPSData = JSON.parse(line);
                    }
                    catch { }
                }
            }
        });
        perfPS.on('exit', () => { perfPS = null; });
        perfPS.on('error', () => { perfPS = null; });
    }
    catch {
        perfPS = null;
    }
}
function psStop() { try {
    if (perfPS)
        perfPS.kill();
}
catch { } perfPS = null; perfPSData = {}; }
// Sensor tambahan (suhu, kipas, tegangan, daya) bila LibreHardwareMonitor berjalan dengan Remote Web Server
async function lhmFetch() {
    try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 700);
        const r = await fetch('http://127.0.0.1:8085/data.json', { signal: ctl.signal });
        clearTimeout(t);
        const j = await r.json(), out = [];
        lhmWalk(j, { t: '', i: '' }, '', out);
        perfLHM = out.length ? out : null;
    }
    catch {
        perfLHM = null;
    }
}
function findDrives() {
    perfDrives = [];
    if (process.platform === 'win32') {
        for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
            try {
                const root = L + ':\\';
                if (fs.existsSync(root))
                    perfDrives.push({ n: L + ':', r: root });
            }
            catch { }
        }
    }
    else
        perfDrives.push({ n: '/', r: '/' });
}
function perfStep() {
    perfN++;
    const cpus = os.cpus(), ps = perfPSData || {}, L = perfLHM || [];
    const now = cpus.map(c => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
    let per = [];
    if (perfPrev && perfPrev.length === now.length)
        per = now.map((c, k) => { const p = perfPrev[k], dt = c.total - p.total, di = c.idle - p.idle; return dt > 0 ? Math.max(0, Math.min(100, (1 - di / dt) * 100)) : 0; });
    perfPrev = now;
    const load = per.length ? per.reduce((a, b) => a + b, 0) / per.length : 0;
    const tot = os.totalmem(), used = tot - os.freemem();
    if (perfN % 2 === 1)
        lhmFetch();
    const cpuS = L.filter(s => /cpu/i.test(s.ic));
    const gpuS = L.filter(s => !/cpu|mainboard|chip|ram|hdd|nic/i.test(s.ic) && /nvidia|ati\.png|amd|gpu|intel|radeon|geforce/i.test(s.ic + ' ' + s.hw));
    const base = (cpus[0] && cpus[0].speed) || 0;
    const cClock = lhmPick(cpuS, 'clocks', [/core.*#1/i, /core/i]);
    const freq = ps.cpuMhz || cClock || base || null;
    const disks = [];
    for (const d of perfDrives) {
        try {
            const s = fs.statfsSync(d.r), total = Number(s.blocks) * Number(s.bsize);
            if (total > 0)
                disks.push({ n: d.n, total, used: total - Number(s.bfree) * Number(s.bsize) });
        }
        catch { }
    }
    perfLast = {
        cpu: { model: ((cpus[0] && cpus[0].model) || '').replace(/\s+/g, ' ').trim(), threads: cpus.length, load, per, freq, max: Math.max(base * 1.5, freq || 0) || null,
            tempC: lhmPick(cpuS, 'temperatures', [/package|tctl|tdie|cpu/i, /average|max/i]) ?? ps.tempC ?? null,
            powerW: lhmPick(cpuS, 'powers', [/package|cpu/i]), voltage: lhmPick(cpuS, 'voltages', [/vcore|core|vid/i]) },
        mem: { totalGB: tot / 1073741824, usedGB: used / 1073741824, pct: tot ? used / tot * 100 : 0, mhz: ps.ramMhz || null },
        gpu: { name: ps.gpuName || null, driver: ps.gpuDriver || null,
            load: lhmPick(gpuS, 'load', [/gpu core|core/i]) ?? (ps.gpuLoad != null ? Math.min(100, ps.gpuLoad) : null),
            memMB: lhmPick(gpuS, 'smalldata', [/memory used|used/i], false) ?? ps.gpuMemMB ?? null, memTotalMB: ps.gpuMemTotalMB ?? lhmPick(gpuS, 'smalldata', [/memory total|total/i], false),
            clock: lhmPick(gpuS, 'clocks', [/gpu core|core/i]), memClock: lhmPick(gpuS, 'clocks', [/memory/i], false),
            tempC: lhmPick(gpuS, 'temperatures', [/gpu core|core|gpu/i]) ?? ps.gpuTempC ?? null, powerW: lhmPick(gpuS, 'powers', [/package|gpu|core/i]), voltage: lhmPick(gpuS, 'voltages', [/core|gpu/i]) },
        fans: L.filter(s => (s.grp || '').toLowerCase() === 'fans').map(s => ({ n: s.name, rpm: lhmNum(s.val) })),
        system: ps.system || null,
        disks, uptime: os.uptime(), lhm: !!perfLHM, ps: Object.keys(ps).length > 0
    };
}
function perfStopAll() { if (perfTimer)
    clearInterval(perfTimer); perfTimer = null; psStop(); }
function start(dir) {
    if (perfTimer)
        return;
    perfPrev = null;
    perfN = 0;
    perfLHM = null;
    findDrives();
    psStart(dir);
    lhmFetch();
    perfStep();
    perfTimer = setInterval(perfStep, 2000);
}
const last = () => perfLast;
module.exports = { start, stop: perfStopAll, last };
