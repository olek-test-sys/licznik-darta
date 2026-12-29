// Geometria tarczy na obrazie z kamery i wykrywanie nowej lotki. Same obliczenia, bez ekranu.
import { ORDER } from './dartboard.js';
// Prawdziwe wymiary tarczy w mm od środka
export const MM = { bull: 6.35, outer: 15.9, t1: 99, t2: 107, d1: 162, d2: 170 };
const at = (r, deg) => { const a = (deg * Math.PI) / 180; return [r * Math.sin(a), -r * Math.cos(a)]; };
// Punkty do zaznaczenia: zewnętrzna krawędź podwójnych na drucie między dwoma polami
export const CORNERS = [['20', '1', 9], ['6', '10', 99], ['3', '19', 189], ['11', '14', 279]].map(([a, b, deg]) => ({ a, b, mm: at(MM.d2, deg) }));

// Przekształcenie perspektywiczne z 4 par punktów, null gdy punkty są ułożone bez sensu
export function homography(from, to) {
  const m = from.flatMap(([x, y], i) => { const [u, v] = to[i]; return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]; });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-9) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[8] / r[i]);
}
export const project = (h, [x, y]) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
// Cztery punkty muszą iść zgodnie z ruchem wskazówek zegara i tworzyć wypukły czworokąt
export const goodCorners = p => p.length === 4 && p.every((_, i) => {
  const [a, b, c] = [p[i], p[(i + 1) % 4], p[(i + 2) % 4]];
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 400;
});
// Punkt w mm od środka -> lotka, 'M' poza podwójnymi
export function fieldAt([x, y]) {
  const r = Math.hypot(x, y);
  if (r > MM.d2) return 'M';
  if (r <= MM.bull) return 'D25';
  if (r <= MM.outer) return 'S25';
  const n = ORDER[Math.floor(((Math.atan2(x, -y) * 180) / Math.PI + 369) / 18) % 20];
  return r >= MM.d1 ? 'D' + n : r > MM.t2 ? `S${n}o` : r >= MM.t1 ? 'T' + n : `S${n}i`;
}
// Druty tarczy jako listy punktów w mm, do narysowania na obrazie
export const WIRES = [
  ...[MM.bull, MM.outer, MM.t1, MM.t2, MM.d1, MM.d2].map(r => Array.from({ length: 61 }, (_, i) => at(r, i * 6))),
  ...ORDER.map((_, i) => [at(MM.outer, i * 18 + 9), at(MM.d2, i * 18 + 9)]),
];

// Klatka to kwadrat SIDE x SIDE, kolory jeden za drugim: całe R, całe G, całe B (albo jeden kanał).
export const SIDE = 128;
// Numery punktów, w których zmienił się któryś kolor, po wyrównaniu ogólnej jasności i odcienia
function moved(a, b) {
  const px = SIDE * SIDE, hit = new Uint8Array(px), out = [];
  for (let c = 0; c < a.length; c += px) {
    let sum = 0; for (let i = c; i < c + px; i++) sum += a[i] - b[i];
    const mean = sum / px; for (let i = 0; i < px; i++) if (Math.abs(a[c + i] - b[c + i] - mean) > 28) hit[i] = 1;
  }
  for (let i = 0; i < px; i++) if (hit[i]) out.push(i);
  return out;
}
export const changed = (a, b) => moved(a, b).length / (SIDE * SIDE);
// Miejsce zmiany: środek i bok kwadratu, bez pojedynczych zakłóceń na brzegach
export function whereChanged(a, b) {
  const p = moved(a, b); if (!p.length) return null;
  const span = v => { v.sort((q, r) => q - r); return [v[Math.floor(v.length * 0.03)], v[Math.ceil(v.length * 0.97) - 1]]; };
  const [x0, x1] = span(p.map(i => i % SIDE)), [y0, y1] = span(p.map(i => Math.floor(i / SIDE)));
  return { x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, side: Math.max(x1 - x0, y1 - y0) + 1 };
}
// Dostaje kolejne małe klatki. Zwraca 'dart' (nowa lotka), 'clean' (lotki wyjęte), 'moved' (przesunięty telefon) albo null.
export function createWatcher() {
  const NEW = 0.0022, STILL = 0.0015, MOVED = 0.3;
  let prev = null, base = null, clean = null, calm = 0, n = 0, done = false, spot = null, old = null;
  const empty = f => { base = clean = f; n = 0; done = false; };
  return {
    get darts() { return n; },
    get spot() { return spot; }, // miejsce ostatniej nowej lotki
    // po dotknięciu telefonu obraz mógł się lekko przesunąć, więc punkt odniesienia bierzemy od nowa
    rebase() { old = base ?? old; prev = base = null; calm = 0; if (!n) clean = null; },
    // kolejka wpisana: następna spokojna zmiana to wyjęcie lotek
    visitDone() { done = n > 0; },
    feed(f) {
      calm = prev && changed(f, prev) < STILL ? calm + 1 : 0; prev = f;
      if (calm < 2) return null;
      if (!base) {
        // lotki mogły zniknąć tuż po dotknięciu: obraz jest wtedy bliższy pustej tarczy niż poprzedniemu
        if (n && clean && old && changed(f, clean) < changed(f, old)) { empty(f); return 'clean'; }
        base = f; if (!n) clean = f; return null;
      }
      const d = changed(f, base);
      if (d < NEW) { if (!n) empty(f); return null; }
      if (n && clean && changed(f, clean) < NEW) { empty(f); return 'clean'; }
      if (d > MOVED) { if (calm < 8) return null; empty(f); return 'moved'; }
      if (done || n >= 3) { if (calm < 4) return null; empty(f); return 'clean'; }
      n++; spot = whereChanged(f, base); base = f; return 'dart';
    },
  };
}
