// Zasady gry. Mecz to ustawienia + lista lotek; cały stan wynika z ich odtworzenia,
// dlatego "Cofnij" to po prostu usunięcie ostatniej lotki.
// Zapis lotki: S20, D16, T19, S25 (zewnętrzny bull), D25 (środek, 50), M (pudło).
// Pojedyncza może mieć podaną część pola: S20i (przy środku) albo S20o (przy podwójnej).
// Samo S20 to rzut bez tej informacji: starszy albo wpisany z klawiatury. W grze wszystkie trzy znaczą to samo.

export const mult = d => (d === 'M' ? 0 : { S: 1, D: 2, T: 3 }[d[0]]);
export const sector = d => (d === 'M' ? 0 : parseInt(d.slice(1), 10));
export const points = d => mult(d) * sector(d);
export const isDouble = d => d[0] === 'D';

export function isValidDart(d) {
  if (d === 'M') return true;
  const m = /^([SDT])(\d{1,2})([io]?)$/.exec(d);
  if (!m) return false;
  const n = Number(m[2]);
  if (m[3] && (m[1] !== 'S' || n === 25)) return false;
  return (n >= 1 && n <= 20) || (n === 25 && m[1] !== 'T');
}

export function label(d) {
  if (d === 'M') return 'Pudło';
  if (d === 'D25') return '50';
  return d[0] === 'S' ? String(sector(d)) : d;
}

// Na którą podwójną gracz rzuca przy danym wyniku. Przy 50 zamiaru nie znamy
// (często celuje się w 10), więc próba liczy się tylko po trafieniu w bull.
export function doubleAttempt(remaining, dart) {
  if (remaining === 50) return sector(dart) === 25 ? 25 : null;
  return remaining >= 2 && remaining <= 40 && remaining % 2 === 0 ? remaining / 2 : null;
}

// cfg: { start, doubleIn, doubleOut, mode: 'legs' | 'sets', legs, sets }
export function replay(match) {
  const { cfg, players } = match;
  const n = players.length;
  const setsTarget = cfg.mode === 'sets' ? cfg.sets : 1;
  const st = {
    legs: [], setsWon: Array(n).fill(0), legsWon: Array(n).fill(0),
    scores: [], opened: [], leg: null, turn: 0, visit: null,
    setIndex: 0, legIndex: 0, finished: false, winner: null, justWonLeg: false, justWonSet: false,
  };

  const newVisit = () => { st.visit = { p: st.turn, darts: [], pts: [], before: st.scores[st.turn], openedBefore: st.opened[st.turn], attempts: [], t20: [] }; };
  const newLeg = () => {
    const starter = (st.setIndex + st.legIndex) % n;
    st.scores = Array(n).fill(cfg.start);
    st.opened = Array(n).fill(!cfg.doubleIn);
    st.leg = { set: st.setIndex, leg: st.legIndex, starter, visits: [], winner: null };
    st.legs.push(st.leg);
    st.turn = starter;
    newVisit();
  };
  const closeVisit = extra => {
    const v = st.visit;
    st.leg.visits.push(Object.assign(v, { after: st.scores[v.p], scored: v.before - st.scores[v.p], bust: false, checkout: false }, extra));
  };

  newLeg();
  for (const d of match.darts) {
    if (st.finished) break;
    st.justWonLeg = st.justWonSet = false;
    const p = st.turn, v = st.visit;
    v.darts.push(d);
    // Rzut na T20: zakładamy go zawsze, gdy po trafieniu dałoby się jeszcze grać dalej (lub skończyć przy końcu dowolnym)
    if (st.opened[p] && st.scores[p] >= (cfg.doubleOut ? 62 : 60)) v.t20.push(d === 'T20');
    if (!st.opened[p] && isDouble(d)) st.opened[p] = true;
    v.pts.push(st.opened[p] ? points(d) : 0); // punkty faktycznie zaliczone

    if (st.opened[p]) {
      const rem = st.scores[p];
      const target = cfg.doubleOut ? doubleAttempt(rem, d) : null;
      const left = rem - points(d);
      const win = left === 0 && (!cfg.doubleOut || isDouble(d));
      if (target) v.attempts.push({ target, hit: win, dart: d });

      if (win) {
        st.scores[p] = 0;
        closeVisit({ checkout: true });
        st.leg.winner = p;
        st.justWonLeg = true;
        st.legsWon[p]++;
        st.legIndex++;
        if (st.legsWon[p] >= cfg.legs) {
          st.setsWon[p]++;
          st.justWonSet = true;
          if (st.setsWon[p] >= setsTarget) {
            st.finished = true; st.winner = p; st.visit = null;
            continue;
          }
          st.setIndex++; st.legIndex = 0; st.legsWon = Array(n).fill(0);
        }
        newLeg();
        continue;
      }
      if (left <= 0 || (cfg.doubleOut && left === 1)) { // fura
        st.scores[p] = v.before;
        st.opened[p] = v.openedBefore;
        v.pts.fill(0);
        closeVisit({ bust: true });
        st.turn = (p + 1) % n; newVisit();
        continue;
      }
      st.scores[p] = left;
    }
    if (v.darts.length === 3) { closeVisit(); st.turn = (p + 1) % n; newVisit(); }
  }
  return st;
}

// Wszystkie rzucone kolejki po kolei, razem z rozpoczętą
export const visitsOf = st => [...st.legs.flatMap(l => l.visits), ...(st.visit?.darts.length ? [st.visit] : [])];

// Poprawia lotkę nr i w kolejce nr v (z bieżącego lega). Reszta kolejek zostaje przy swoich graczach:
// gdy po zmianie kolejka kończy się wcześniej (fura, zamknięcie), jej nadmiarowe lotki znikają (dropped),
// a gdy trwa dłużej, brakujące lotki to pudła (added). Zamknięcie lega usuwa wszystko, co było po nim.
export function amend(match, v, i, dart) {
  const all = visitsOf(replay(match)), darts = all.slice(0, v).flatMap(x => x.darts);
  const state = () => { const st = replay({ ...match, darts }); return { closed: st.legs.reduce((a, l) => a + l.visits.length, 0), won: st.justWonLeg }; };
  let dropped = 0, added = 0, won = false;
  for (let k = v; k < all.length; k++) {
    if (won) { dropped += all[k].darts.length; continue; }
    const start = state().closed; let done = false;
    const put = d => { darts.push(d); const s = state(); done = s.closed > start; won = done && s.won; };
    all[k].darts.forEach((d, j) => { if (done) dropped++; else put(k === v && j === i ? dart : d); });
    while (!done && k < all.length - 1) { put('M'); added++; }
  }
  return { darts, dropped, added, won };
}

// Podpowiedź zamknięcia: najłatwiejsza droga, z ulubionymi podwójnymi na końcu.
const DOUBLE_COST = { 20: 0, 16: 0.5, 8: 1, 12: 1.5, 18: 1.5, 10: 1.5, 4: 2, 14: 2, 6: 2, 2: 2.5, 25: 14 };
const throwCost = d => (sector(d) === 25 ? (d[0] === 'D' ? 14 : 8) : d[0] === 'S' ? 3.2 : d[0] === 'T' ? 5 - sector(d) / 100 : 5.2);
const ALL = [];
for (const m of ['S', 'T', 'D']) for (let i = 20; i >= 1; i--) ALL.push(m + i);
ALL.push('S25', 'D25');
const common = new Map();

// own: { costs, memo } gracza albo null, gdy liczą się koszty wspólne dla wszystkich
function route(rem, darts, doubleOut, own = null) {
  const memo = own?.memo ?? common, costs = own?.costs ?? DOUBLE_COST;
  const key = `${rem}|${darts}|${doubleOut}`;
  if (memo.has(key)) return memo.get(key);
  let best = null;
  const offer = (cost, path) => { if (!best || cost < best.cost - 1e-9) best = { cost, path }; };
  for (const d of ALL) {
    const left = rem - points(d);
    if (left === 0 && (!doubleOut || isDouble(d))) offer(doubleOut ? costs[sector(d)] ?? 3 : throwCost(d) + (d[0] === 'S' ? 0 : 2), [d]);
    else if (darts > 1 && left >= (doubleOut ? 2 : 1)) {
      const next = route(left, darts - 1, doubleOut, own);
      if (next) offer(throwCost(d) + (doubleOut || d[0] === 'S' ? 0 : 2) + next.cost, [d, ...next.path]);
    }
  }
  memo.set(key, best);
  return best;
}

export function checkout(remaining, darts, doubleOut = true) {
  if (remaining > 60 * darts || darts < 1) return null;
  return route(remaining, darts, doubleOut)?.path ?? null;
}

// Koszty podwójnych według skuteczności gracza. doubles: [{ target, attempts, hits }].
// Mało prób niewiele zmienia: wynik jest ściągany do średniej gracza, jakby miał na każdej CAUTION dodatkowych prób.
const MIN_OWN = 20, CAUTION = 15;
export function ownDoubles(doubles) {
  const known = doubles.filter(x => x.target !== 25), sum = k => known.reduce((a, x) => a + x[k], 0);
  const attempts = sum('attempts'), hits = sum('hits');
  if (attempts < MIN_OWN || !hits) return null;
  const mean = hits / attempts, costs = { ...DOUBLE_COST };
  for (const x of known) {
    const rate = (x.hits + CAUTION * mean) / (x.attempts + CAUTION);
    costs[x.target] = (DOUBLE_COST[x.target] ?? 3) - 2.5 * Math.log2(rate / mean);
  }
  return { costs, memo: new Map() };
}
// Droga na podwójną, którą gracz trafia najlepiej, ale nigdy dłuższa niż zwykła podpowiedź.
export function ownCheckout(remaining, darts, own) {
  const usual = checkout(remaining, darts, true);
  if (!usual || !own || usual.at(-1) === 'D25') return usual;
  return route(remaining, usual.length, true, own)?.path ?? usual;
}
