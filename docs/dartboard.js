// Tarcza do wpisywania lotek. Pierścienie są szersze niż na prawdziwej tarczy, żeby dało się w nie trafić palcem.
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
// Wewnętrzne pojedyncze jest wąskie, bo daje te same punkty co zewnętrzne.
const R = { bull: 15, outer: 32, t1: 53, t2: 88, d1: 116, d2: 150 };

// Punkt względem środka tarczy (promień tarczy = 150) -> lotka albo null poza tarczą
export function dartAt(x, y) {
  const r = Math.hypot(x, y);
  if (r > R.d2) return null;
  if (r <= R.bull) return 'D25';
  if (r <= R.outer) return 'S25';
  const deg = (Math.atan2(x, -y) * 180) / Math.PI;
  const n = ORDER[Math.floor((deg + 369) / 18) % 20];
  return (r >= R.d1 ? 'D' : r >= R.t1 && r <= R.t2 ? 'T' : 'S') + n;
}

export function inputBoard() {
  const pt = (r, deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`; };
  const bed = (d, i, a, b, fill) => { const s = i * 18 - 9, e = s + 18; return `<path data-d="${d}" fill="${fill}" d="M${pt(a, s)}L${pt(b, s)}A${b} ${b} 0 0 1 ${pt(b, e)}L${pt(a, e)}A${a} ${a} 0 0 0 ${pt(a, s)}z"/>`; };
  return `<div id="zoom"><svg id="target" viewBox="-152 -152 304 304" role="img" aria-label="Tarcza do wpisywania lotek">${ORDER.map((n, i) => {
    const dark = i % 2 === 0, single = dark ? 'var(--b-dark)' : 'var(--b-light)', ring = dark ? 'var(--b-red)' : 'var(--b-green)';
    return bed('S' + n, i, R.outer, R.t1, single) + bed('T' + n, i, R.t1, R.t2, ring) + bed('S' + n, i, R.t2, R.d1, single) + bed('D' + n, i, R.d1, R.d2, ring)
      + `<text transform="translate(${pt(102, i * 18)})" dy="6" text-anchor="middle" style="fill:${dark ? 'var(--b-on-dark)' : 'var(--b-on-light)'}">${n}</text>`;
  }).join('')}<circle data-d="S25" r="${R.outer}" fill="var(--b-green)"/><circle data-d="D25" r="${R.bull}" fill="var(--b-red)"/></svg></div>`;
}
