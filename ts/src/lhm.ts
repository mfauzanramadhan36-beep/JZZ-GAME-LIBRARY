// Pembaca data sensor LibreHardwareMonitor (suhu, kipas, tegangan, daya)
interface LhmNode { Text?: string; Value?: string; ImageURL?: string; Children?: LhmNode[]; }
interface LhmSensor { hw: string; ic: string; grp: string; name: string; val: string; }

const LHM_GROUPS = /^(voltages|temperatures|fans|powers|clocks|load|controls|data|smalldata|factors|levels|throughput|currents|flows|energy)$/i;
function lhmWalk(n: LhmNode, hw: { t: string; i: string }, grp: string, out: LhmSensor[]): void {
  const kids = n.Children || [];
  if (!kids.length && n.Value !== undefined && n.Text !== undefined) { out.push({ hw: hw.t, ic: hw.i, grp, name: String(n.Text), val: n.Value }); return; }
  for (const c of kids) {
    if (LHM_GROUPS.test(c.Text || '')) lhmWalk(c, hw, String(c.Text), out);
    else lhmWalk(c, { t: String(c.Text || hw.t), i: String(c.ImageURL || hw.i || '') }, grp, out);
  }
}
const lhmNum = (v: unknown): number | null => { const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
function lhmPick(list: LhmSensor[], grp: string, res: RegExp[], fallback = true): number | null {
  const g = list.filter(s => (s.grp || '').toLowerCase() === grp);
  for (const re of res) { const s = g.find(x => re.test(x.name)); if (s) return lhmNum(s.val); }
  return fallback && g[0] ? lhmNum(g[0].val) : null;
}

module.exports = { lhmWalk, lhmNum, lhmPick };
