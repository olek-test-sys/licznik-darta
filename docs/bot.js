// Bot rzuca jak człowiek: celuje w konkretne pole prawdziwej tarczy (wymiary w mm),
// a rozrzut lotek zależy od poziomu. Dlatego myli się w sąsiednie pola, pudłuje i męczy się na podwójnych.
import { ORDER } from './dartboard.js';
import { checkout, points, sector } from './engine.js';

// [średnia na kolejkę w 501 z końcem na podwójnej, rozrzut w mm], wyznaczone symulacją
export const LEVELS = [[13.6, 50], [17.1, 42], [20.5, 36], [25.8, 30], [30.1, 26], [35.8, 22], [41.4, 19], [48.9, 16], [55.8, 14], [63.8, 12], [74.5, 10], [87.1, 8]];

export function spreadFor(avg) {
  const a = Math.min(LEVELS.at(-1)[0], Math.max(LEVELS[0][0], avg));
  const i = Math.max(1, LEVELS.findIndex(l => l[0] >= a)), [x0, y0] = LEVELS[i - 1], [x1, y1] = LEVELS[i];
  return y0 + ((y1 - y0) * (a - x0)) / (x1 - x0);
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

// st: wynik replay() w chwili rzutu bota
export function botDart(st, cfg, avg, rnd = Math.random) {
  const p = st.turn;
  return throwAt(botTarget(st.scores[p], 3 - st.visit.darts.length, st.opened[p], cfg.doubleOut), spreadFor(avg), rnd);
}
