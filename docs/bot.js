// Bot rzuca jak człowiek: celuje w konkretne pole prawdziwej tarczy (wymiary w mm),
// a rozrzut lotek zależy od poziomu. Dlatego myli się w sąsiednie pola, pudłuje i męczy się na podwójnych.
import { ORDER } from './dartboard.js';
import { checkout, doubleAttempt, points, sector } from './engine.js';

// Wyznaczone symulacją 501 z końcem na podwójnej: średnia na kolejkę zależy od rozrzutu lotek (mm) i od skuteczności
// na podwójnych (%), bo długie kończenie ją obniża. Dzięki tabeli bot trzyma oba ustawienia naraz.
const SPREADS = [150, 110, 80, 60, 50, 42, 36, 30, 26, 22, 19, 16, 14, 12, 10, 8, 6, 4];
const AVERAGES = [
  [5, [10, 12.9, 15.3, 17.3, 18.9, 20.2, 21.2, 22.4, 23.7, 25.3, 27.1, 28.4, 30, 31.7, 33.5, 34.7, 37.1, 41.1]],
  [10, [11.5, 15.4, 19.2, 22.2, 24.3, 25.9, 27.5, 29.9, 31.3, 33.9, 37.4, 41.1, 43, 47.6, 49.4, 55.3, 59.8, 64.9]],
  [20, [13.1, 17.7, 22.2, 25.8, 28.1, 30.7, 32.6, 35.2, 37.4, 41.5, 45.1, 50.5, 55.3, 60.8, 67.6, 74.3, 82.8, 94.4]],
  [35, [13.9, 18.8, 23.8, 28.1, 30.7, 33, 35.3, 38.3, 41.1, 44.9, 49.5, 56, 61.5, 68, 76.5, 85.3, 96.5, 113]],
  [60, [14.6, 19.8, 24.9, 29.4, 32.3, 34.6, 37.2, 39.8, 42.8, 47.8, 51.9, 59.1, 66, 73.1, 81.8, 92.5, 104.7, 123.4]],
  [100, [15, 20.4, 25.8, 30.2, 33, 35.7, 37.9, 41.1, 43.9, 48.6, 53.7, 61, 67.5, 75.5, 85, 96, 110.4, 129.9]],
];
export const DOUBLE_MIN = 5; // poniżej tego legi ciągnęłyby się bez końca
const USUAL = [[10.4, 1.8], [13.6, 2.6], [17.1, 3.5], [20.5, 4.6], [25, 6.2], [29.7, 8.4], [35.3, 10.8], [41.5, 14], [48.9, 17.5], [55.7, 20.6], [64.2, 25.1], [74.1, 30.1], [86.8, 38.8], [102.3, 48.5], [124.9, 68.8]]; // [średnia, zwykła skuteczność podwójnych]

// Odczyt z tabeli punktów [x, y] rosnących po x, z wartościami pośrednimi
function interpolate(points, x) {
  const a = Math.min(points.at(-1)[0], Math.max(points[0][0], x));
  const i = Math.max(1, points.findIndex(q => q[0] >= a)), [x0, y0] = points[i - 1], [x1, y1] = points[i];
  return y0 + ((y1 - y0) * (a - x0)) / (x1 - x0);
}
const curve = (dbl, f) => interpolate(AVERAGES.map(([d, avgs]) => [d, f(avgs)]), dbl);
export const usualDouble = avg => Math.max(DOUBLE_MIN, Math.round(interpolate(USUAL, avg)));
export const spreadFor = (avg, dbl = usualDouble(avg)) => curve(dbl, avgs => interpolate(avgs.map((a, i) => [a, SPREADS[i]]), avg));
// Średnie możliwe przy danej skuteczności podwójnych: [najniższa, najwyższa]
export const averageRange = dbl => [curve(dbl, a => a[0]), curve(dbl, a => a.at(-1))];

// Poziom bota dopasowanego do gracza: startuje od jego średniej, a po każdym meczu przesuwa się o STEP,
// w górę po wygranej gracza i w dół po przegranej, więc wygrane wyrównują się do mniej więcej połowy.
// last: { bot: poziom w ostatnim meczu, won: 1 wygrał gracz, -1 bot, 0 ktoś inny } albo null
const STEP = 2, DRIFT = 12;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export function nextLevel(avg, last) {
  const base = clamp(avg ?? 30, 15, 85);
  return Math.round(clamp(last ? clamp(last.bot + STEP * last.won, base - DRIFT, base + DRIFT) : base, 12, 95));
}

function landing(x, y) {
  const r = Math.hypot(x, y);
  if (r <= 6.35) return 'D25';
  if (r <= 15.9) return 'S25';
  if (r > 170) return 'M';
  const n = ORDER[Math.floor(((Math.atan2(x, -y) * 180) / Math.PI + 369) / 18) % 20];
  return (r >= 162 ? 'D' : r >= 99 && r <= 107 ? 'T' : 'S') + n;
}

export function throwAt(target, spread, rnd = Math.random) {
  const r = sector(target) === 25 ? 0 : { S: 134, D: 166, T: 103 }[target[0]];
  const a = (ORDER.indexOf(sector(target)) * 18 * Math.PI) / 180;
  const u = Math.sqrt(-2 * Math.log(1 - rnd())) * spread, v = 2 * Math.PI * rnd();
  return landing((r && r * Math.sin(a)) + u * Math.cos(v), (r && -r * Math.cos(a)) + u * Math.sin(v));
}

export function botTarget(remaining, dartsLeft, opened, doubleOut) {
  if (!opened) return 'D20';
  const way = checkout(remaining, dartsLeft, doubleOut) ?? checkout(remaining, 3, doubleOut);
  if (way) return way[0];
  return remaining - points('T20') >= 2 ? 'T20' : 'S20';
}

// Rzut na kończącą podwójną trafia z ustawioną szansą (dbl, w procentach). Pudło ląduje tam, gdzie zwykle przy tym rozrzucie.
// Środek (50) zostaje przy naturalnej celności, bo jest dużo trudniejszy.
export function botThrow(st, cfg, spread, dbl, rnd = Math.random) {
  const p = st.turn, rem = st.scores[p];
  const target = botTarget(rem, 3 - st.visit.darts.length, st.opened[p], cfg.doubleOut);
  const finishing = cfg.doubleOut && st.opened[p] && rem <= 40 && target === 'D' + doubleAttempt(rem, target);
  if (!finishing) return throwAt(target, spread, rnd);
  if (rnd() * 100 < dbl) return target;
  for (let i = 0; i < 200; i++) { const d = throwAt(target, spread, rnd); if (d !== target) return d; }
  return 'M';
}

// st: wynik replay() w chwili rzutu bota
export const botDart = (st, cfg, avg, dbl = usualDouble(avg), rnd = Math.random) => botThrow(st, cfg, spreadFor(avg, dbl), dbl, rnd);
