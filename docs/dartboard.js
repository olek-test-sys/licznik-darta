// Tarcza do wpisywania lotek.
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
// Układ i proporcje zbliżone do prawdziwej tarczy, numery są poza polami. Potrójne i podwójne są poszerzone pod palec.
const R = { bull: 13, outer: 30, t1: 71, t2: 99, d1: 129, d2: 150 };

// Punkt względem środka tarczy (promień tarczy = 150) -> lotka albo null poza tarczą
export function dartAt(x, y) {
  const r = Math.hypot(x, y);
  if (r > R.d2) return null;
  if (r <= R.bull) return 'D25';
  if (r <= R.outer) return 'S25';
  const deg = (Math.atan2(x, -y) * 180) / Math.PI;
  const n = ORDER[Math.floor((deg + 369) / 18) % 20];
  return r >= R.d1 ? 'D' + n : r > R.t2 ? `S${n}o` : r >= R.t1 ? 'T' + n : `S${n}i`;
}

export function inputBoard() {
  const pt = (r, deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`; };
  const bed = (d, i, a, b, fill) => { const s = i * 18 - 9, e = s + 18; return `<path data-d="${d}" fill="${fill}" d="M${pt(a, s)}L${pt(b, s)}A${b} ${b} 0 0 1 ${pt(b, e)}L${pt(a, e)}A${a} ${a} 0 0 0 ${pt(a, s)}z"/>`; };
  return `<div id="zoom"><svg id="target" viewBox="-171 -171 342 342" role="img" aria-label="Tarcza do wpisywania lotek">${ORDER.map((n, i) => {
    const dark = i % 2 === 0, single = dark ? 'var(--b-dark)' : 'var(--b-light)', ring = dark ? 'var(--b-red)' : 'var(--b-green)';
    return bed(`S${n}i`, i, R.outer, R.t1, single) + bed('T' + n, i, R.t1, R.t2, ring) + bed(`S${n}o`, i, R.t2, R.d1, single) + bed('D' + n, i, R.d1, R.d2, ring)
      + `<text transform="translate(${pt(161, i * 18)})" dy="6" text-anchor="middle">${n}</text>`;
  }).join('')}<circle data-d="S25" r="${R.outer}" fill="var(--b-green)"/><circle data-d="D25" r="${R.bull}" fill="var(--b-red)"/></svg></div>`;
}
