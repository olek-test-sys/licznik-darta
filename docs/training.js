// Trening podwójnych. Zapis: { id, player, at, mode: 'all' | 'one', target, hits: '0101…' }, znak na każdą lotkę.
// 'all' to runda po 3 lotki na każdą podwójną od D1 do D20 i środek (63 lotki).
export const TARGETS = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
export const ROUND = TARGETS.length * 3;
export const drillTarget = (d, i = d.hits.length) => (d.mode === 'one' ? d.target : TARGETS[Math.floor(i / 3)]);
export const drillDone = d => d.mode === 'all' && d.hits.length >= ROUND;
export const okDrill = d => d && typeof d.id === 'string' && typeof d.player === 'string' && Number.isFinite(d.at)
  && (d.mode === 'all' || (d.mode === 'one' && TARGETS.includes(d.target))) && typeof d.hits === 'string' && /^[01]+$/.test(d.hits) && (d.mode === 'one' || d.hits.length <= ROUND);

export function drillStats(list, player) {
  const by = new Map(TARGETS.map(t => [t, { target: t, attempts: 0, hits: 0 }])), rounds = [];
  for (const d of list) {
    if (d.kind === 'close' || d.player !== player) continue; // zamknięcia mają własne statystyki
    [...d.hits].forEach((h, i) => { const x = by.get(drillTarget(d, i)); x.attempts++; if (h === '1') x.hits++; });
    if (drillDone(d)) rounds.push({ at: d.at, hits: [...d.hits].filter(h => h === '1').length });
  }
  const targets = [...by.values()].map(x => ({ ...x, pct: x.attempts ? (x.hits / x.attempts) * 100 : null }));
  const tried = targets.filter(x => x.attempts), sum = k => tried.reduce((a, x) => a + x[k], 0);
  const known = tried.filter(x => x.attempts >= 6).sort((a, b) => a.pct - b.pct || b.attempts - a.attempts);
  return { targets: tried, attempts: sum('attempts'), hits: sum('hits'), pct: sum('attempts') ? (sum('hits') / sum('attempts')) * 100 : null,
    rounds, best: rounds.length ? Math.max(...rounds.map(r => r.hits)) : null, weakest: known[0] ?? null };
}
