import { ORDER } from './dartboard.js';
import { checkout, replay, sector } from './engine.js';

// Gdzie ląduje lotka, która miała trafić w podwójną
export function missKind(target, dart) {
  if (dart === 'M') return 'out';
  if (sector(dart) === target) return dart[0] === 'S' ? 'single' : 'other';
  const i = ORDER.indexOf(target);
  return [ORDER[(i + 1) % 20], ORDER[(i + 19) % 20]].includes(sector(dart)) ? 'near' : 'other';
}
const CHANCES = [[2, 40], [41, 100], [101, 170]];

// Średnia na kolejkę = punkty / lotki * 3. Fura to 0 punktów i pełna kolejka (3 lotki).
const visitDarts = v => (v.bust ? 3 : v.darts.length);
const average = vs => {
  const darts = vs.reduce((a, v) => a + visitDarts(v), 0);
  return darts ? (vs.reduce((a, v) => a + v.scored, 0) / darts) * 3 : null;
};
// Skuteczność w podanych kolejkach: podwójne i potrójna 20, każda jako { hits, n, pct }
export function accuracy(visits) {
  const rate = a => { const hits = a.filter(Boolean).length; return { hits, n: a.length, pct: pct(hits, a.length) }; };
  return { doubles: rate(visits.flatMap(v => v.attempts.map(a => a.hit))), t20: rate(visits.flatMap(v => v.t20)) };
}
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const pct = (a, b) => (b ? (a / b) * 100 : null);

// Suma 3 ostatnich lotek gracza w tym meczu (lotki z fury to 0), null przed trzecią lotką.
export function lastThree(match, p, st = replay(match)) {
  const pts = st.legs.flatMap(l => l.visits).filter(v => v.p === p).flatMap(v => v.pts);
  if (st.visit?.p === p) pts.push(...st.visit.pts);
  return pts.length < 3 ? null : pts.slice(-3).reduce((a, b) => a + b, 0);
}

// Usuwa gracza ze statystyk: w meczach z innymi zostaje jako osoba bez profilu, żeby nie ruszać ich wyników.
export function forget(history, id) {
  return history.map(m => ({ ...m, players: m.players.map(p => (p.id === id ? { ...p, id: null } : p)) })).filter(m => m.players.some(p => p.id));
}

// picks: [{ match, p }] - mecz i pozycja gracza w tym meczu
export function compute(picks) {
  const visits = [], first = [], doubles = new Map(), variants = new Map(), trend = [];
  const hits = { S: 0, D: 0, T: 0, M: 0 }, sectors = new Map();
  const regions = {}, byVisit = [];
  let matches = 0, matchesWon = 0, legs = 0, legsWon = 0, highCheckout = null;
  let chances = 0, chancesWon = 0;
  const phases = [[], [], []], firstLeg = [], lastLeg = []; // leg podzielony na trzy równe części punktów
  const finishes = CHANCES.map(([lo, hi]) => ({ lo, hi, n: 0, won: 0 }));

  for (const { match, p } of picks) {
    const st = replay(match), mine = [], mineFirst = [];
    if (st.finished && match.players.length > 1) { matches++; if (st.winner === p) matchesWon++; }
    for (const leg of st.legs) {
      const vs = leg.visits.filter(v => v.p === p);
      mine.push(...vs);
      mineFirst.push(...vs.slice(0, 3));
      vs.forEach((v, i) => (byVisit[Math.min(i, 10)] ??= []).push(v));
      if (leg.winner !== null) {
        legs++;
        if (match.cfg.doubleOut && vs.some(v => v.attempts.length)) { chances++; if (leg.winner === p) chancesWon++; }
      }
      if (leg.winner === p) {
        legsWon++;
        const key = `${match.cfg.start}${match.cfg.doubleIn ? ', start od podwójnej' : ''}${match.cfg.doubleOut ? '' : ', koniec dowolny'}`;
        if (!variants.has(key)) variants.set(key, []);
        variants.get(key).push(vs.reduce((a, v) => a + v.darts.length, 0));
        const last = vs.at(-1);
        if (match.cfg.doubleOut) highCheckout = Math.max(highCheckout ?? 0, last.before);
      }
    }
    for (const v of mine) {
      phases[Math.min(2, Math.floor(((match.cfg.start - v.before) * 3) / match.cfg.start))].push(v);
      if (!match.cfg.doubleOut || !v.openedBefore || !checkout(v.before, 3)) continue;
      const f = finishes.find(x => v.before >= x.lo && v.before <= x.hi);
      f.n++; if (v.checkout) f.won++;
    }
    const whole = st.legs.filter(l => l.winner !== null);
    if (whole.length > 1) { firstLeg.push(...whole[0].visits.filter(v => v.p === p)); lastLeg.push(...whole.at(-1).visits.filter(v => v.p === p)); }
    visits.push(...mine);
    first.push(...mineFirst);
    if (mine.length) trend.push({ date: match.startedAt, avg: average(mine), first: average(mineFirst) });
  }

  for (const v of visits) {
    for (const d of v.darts) {
      hits[d[0]]++;
      regions[d] = (regions[d] || 0) + 1;
      if (d !== 'M') sectors.set(sector(d), (sectors.get(sector(d)) || 0) + 1);
    }
    for (const a of v.attempts) {
      const x = doubles.get(a.target) || { target: a.target, attempts: 0, hits: 0, miss: { single: 0, out: 0, near: 0, other: 0 } };
      x.attempts++; if (a.hit) x.hits++; else x.miss[missKind(a.target, a.dart)]++;
      doubles.set(a.target, x);
    }
  }
  const dbl = [...doubles.values()].map(x => ({ ...x, pct: pct(x.hits, x.attempts) }))
    .sort((a, b) => b.hits - a.hits || b.pct - a.pct || a.attempts - b.attempts);
  const attempts = dbl.reduce((a, x) => a + x.attempts, 0);
  const dHits = dbl.reduce((a, x) => a + x.hits, 0);
  const darts = visits.reduce((a, v) => a + v.darts.length, 0);
  const atLeast = n => visits.filter(v => v.scored >= n).length;

  return {
    visits: visits.length, darts,
    firstAvg: average(first), avg: average(visits),
    doubles: dbl, attempts, doubleHits: dHits, doublePct: pct(dHits, attempts),
    dartsPerDouble: dHits ? attempts / dHits : null,
    bestDouble: dbl[0]?.hits ? dbl[0] : null, // najwięcej trafień, tak samo jak kolejność na liście
    chances, chancesWon, chancePct: pct(chancesWon, chances),
    matches, matchesWon, legs, legsWon, highCheckout,
    bestVisit: visits.length ? Math.max(...visits.map(v => v.scored)) : null,
    bustPct: pct(visits.filter(v => v.bust).length, visits.length),
    bands: [60, 80, 100, 140, 180].map(n => [n === 180 ? '180' : n + '+', atLeast(n)]),
    treblePct: pct(hits.T, darts), missPct: pct(hits.M, darts),
    topSectors: [...sectors].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => ({ sector: s, pct: pct(n, darts) })),
    variants: [...variants].map(([name, a]) => ({ name, won: a.length, best: Math.min(...a), avg: mean(a) })),
    trend, regions, t20: accuracy(visits).t20,
    phases: phases.map(average), firstLeg: average(firstLeg), lastLeg: average(lastLeg),
    finishes: finishes.map(f => ({ ...f, pct: pct(f.won, f.n) })),
    byVisit: byVisit.map(vs => ({ avg: average(vs), n: vs.length })),
    spread: [0, 20, 40, 60, 80, 100].map(lo => ({ name: lo === 100 ? '100+' : `${lo}–${lo + 19}`, n: visits.filter(v => v.scored >= lo && (lo === 100 || v.scored < lo + 20)).length })),
  };
}
