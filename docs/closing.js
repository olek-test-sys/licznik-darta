// Trening zamknięć: 10 prób, na każdą najwyżej 3 kolejki, zasady jak w końcówce lega z podwójną.
// Zapis: { id, player, at, kind: 'close', mode: 'auto' | 'one', level, plan: [10 wyników], darts: ['S16i', …] }
// Cały przebieg wynika z planu i lotek, więc "Cofnij" to usunięcie ostatniej lotki.
import { checkout, doubleAttempt, isDouble, isValidDart, ownDoubles, points } from './engine.js';

export const TRIES = 10, VISITS = 3, PASS = 7, MAX_LEVEL = 4;
export const LEVELS = { 1: 'Twoje najlepsze podwójne', 2: 'Pozostałe popularne podwójne', 3: 'Wyniki 41–60', 4: 'Wyniki 61–100' };
const POPULAR = [16, 20, 8, 10, 12, 18, 4, 6, 14, 2]; // od wygodnych, bo pudło do środka zostawia następną podwójną
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const canClose = n => Number.isInteger(n) && n >= 2 && n <= 170 && !!checkout(n, 3);

// Podwójne od najlepszej dla gracza. Przy małej liczbie prób w meczach zostaje zwykła kolejność.
export function ranked(doubles) {
  const own = ownDoubles(doubles);
  return { own, list: own ? [...POPULAR].sort((a, b) => own.costs[a] - own.costs[b]) : POPULAR };
}
function shuffle(a, rnd) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
// n wyników z puli, bez powtórek, dopóki starcza różnych
function draw(pool, n, rnd) { const out = []; while (out.length < n) out.push(...shuffle(pool, rnd)); return out.slice(0, n); }

// 7 prób na danym poziomie, 2 na słabszych podwójnych i 1 trudniejsza
export function makePlan(level, doubles, rnd = Math.random) {
  const { list } = ranked(doubles), best = list.slice(0, 3).map(x => x * 2), rest = list.slice(3).map(x => x * 2), weak = list.slice(-3).map(x => x * 2);
  const pools = { 1: best, 2: rest, 3: range(41, 60), 4: range(61, 100), 5: range(101, 120) };
  const main = draw(pools[level], 7, rnd), extra = shuffle([...draw(weak, 2, rnd), ...draw(pools[Math.max(3, level + 1)], 1, rnd)], rnd);
  const plan = [...main]; // dodatkowe próby na miejscach 3, 6 i 9, żeby runda zaczynała się od swojego poziomu
  extra.forEach((x, i) => plan.splice(2 + i * 3, 0, x));
  return plan;
}

export function replayClosing(d) {
  const plan = [...d.plan], again = new Set(), tries = [];
  const next = () => ({ score: plan[tries.length], left: plan[tries.length], visits: [], attempts: [], closed: false });
  let cur = next(), visit = [], before = cur.left;
  const endTry = closed => {
    cur.closed = closed; tries.push(cur);
    // Niezamknięty wynik wraca raz w tej samej rundzie, dwie próby później
    const i = tries.length + 1;
    if (!closed && d.mode === 'auto' && i < TRIES && !again.has(cur.score) && !plan.slice(tries.length).includes(cur.score)) { again.add(cur.score); plan[i] = cur.score; cur.back = true; }
    cur = tries.length < TRIES ? next() : null;
  };
  for (const dart of d.darts) {
    if (!cur) break;
    if (!visit.length) before = cur.left;
    const target = doubleAttempt(cur.left, dart), left = cur.left - points(dart), win = left === 0 && isDouble(dart), bust = !win && left < 2;
    visit.push(dart);
    if (target) cur.attempts.push({ target, hit: win });
    cur.left = bust ? before : left;
    if (!win && !bust && visit.length < 3) continue;
    cur.visits.push({ darts: visit, bust, before, after: cur.left }); visit = [];
    if (win || cur.visits.length === VISITS) endTry(win);
  }
  return { tries, cur, visit, before: visit.length ? before : cur?.left, plan, closed: tries.filter(t => t.closed).length, done: !cur };
}

export const okClosing = d => d && d.kind === 'close' && typeof d.id === 'string' && typeof d.player === 'string' && Number.isFinite(d.at)
  && ['auto', 'one'].includes(d.mode) && Number.isInteger(d.level) && d.level >= 1 && d.level <= MAX_LEVEL && Array.isArray(d.plan) && d.plan.length === TRIES && d.plan.every(canClose)
  && Array.isArray(d.darts) && d.darts.every(x => typeof x === 'string' && isValidDart(x));

// Poziom na następną rundę: po 7 zamknięciach o jeden wyżej niż w ostatniej pełnej rundzie
export const nextLevel = (level, closed) => Math.min(MAX_LEVEL, level + (closed >= PASS ? 1 : 0));

export function closingStats(list, player) {
  const rounds = [], by = new Map();
  let level = 1, attempts = 0, hits = 0, tries = 0, closed = 0;
  for (const d of list) {
    if (d.kind !== 'close' || d.player !== player) continue;
    const r = replayClosing(d);
    for (const t of r.tries) {
      const x = by.get(t.score) ?? { score: t.score, tries: 0, closed: 0 };
      x.tries++; tries++; if (t.closed) { x.closed++; closed++; }
      by.set(t.score, x);
    }
    for (const t of [...r.tries, ...(r.cur ? [r.cur] : [])]) for (const a of t.attempts) { attempts++; if (a.hit) hits++; }
    if (r.done && d.mode === 'auto') { rounds.push({ at: d.at, level: d.level, closed: r.closed }); level = nextLevel(d.level, r.closed); }
  }
  return { rounds, level, attempts, hits, pct: attempts ? (hits / attempts) * 100 : null, tries, closed, closedPct: tries ? (closed / tries) * 100 : null,
    scores: [...by.values()].sort((a, b) => b.tries - a.tries || a.score - b.score) };
}
