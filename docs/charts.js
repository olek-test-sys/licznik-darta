import { num, perc } from './format.js';
import { ORDER } from './dartboard.js';

const GREEN = 'var(--c1)', ORANGE = 'var(--c2)';
const figure = (svg, hint, before = '') => `<figure>${before}${svg}<figcaption class="readout" aria-live="polite">${hint}</figcaption></figure>`;

export function trendChart(trend) {
  const t = trend.slice(-20);
  if (t.length < 2) return '<p class="note">Wykres pojawi się po dwóch meczach.</p>';
  const W = 340, H = 180, L = 28, R = 36, all = t.flatMap(x => [x.avg, x.first]);
  const lo = Math.floor(Math.min(...all) / 10) * 10, hi = Math.max(lo + 10, Math.ceil(Math.max(...all) / 10) * 10);
  const step = (W - L - R) / (t.length - 1), x = i => L + i * step, y = v => 10 + ((hi - v) * (H - 36)) / (hi - lo);
  const date = d => new Date(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  const line = (k, c, dash) => `<polyline fill="none" stroke="${c}" stroke-width="2" ${dash ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round" points="${t.map((m, i) => `${x(i)},${y(m[k])}`).join(' ')}"/>${t.map((m, i) => `<circle cx="${x(i)}" cy="${y(m[k])}" r="${i === t.length - 1 ? 4.5 : 2.5}" fill="${c}"/>`).join('')}`;
  const end = t.at(-1), gap = Math.abs(y(end.avg) - y(end.first)) < 13 ? 7 : 0, up = end.first >= end.avg ? 1 : -1;
  const endLabel = (v, dy) => `<text x="${W - R + 8}" y="${y(v) + 4 + dy}" style="fill:var(--ink);font-weight:700">${num(v, 0)}</text>`;
  const key = (c, dash, name) => `<span><svg viewBox="0 0 24 8"><line x1="0" x2="24" y1="4" y2="4" stroke="${c}" stroke-width="3" ${dash ? 'stroke-dasharray="5 4"' : ''}/></svg>${name}</span>`;
  return figure(`<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Średnie w kolejnych meczach">
    ${[lo, (lo + hi) / 2, hi].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${num(v, 0)}</text>`).join('')}
    ${line('first', ORANGE, true)}${line('avg', GREEN)}${endLabel(end.first, -gap * up)}${endLabel(end.avg, gap * up)}
    <text x="${L}" y="${H - 4}">${date(t[0].date)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${date(end.date)}</text>
    ${t.map((m, i) => `<rect class="hitbox" tabindex="0" x="${x(i) - step / 2}" y="4" width="${step}" height="${H - 24}" data-tip="${date(m.date)}: wszystkie kolejki ${num(m.avg)}, pierwsze 3 kolejki ${num(m.first)}"/>`).join('')}</svg>`,
  'Dotknij wykresu, żeby zobaczyć dany mecz. Widać najwyżej 20 ostatnich.', `<div class="legend">${key(GREEN, false, 'wszystkie kolejki')}${key(ORANGE, true, 'pierwsze 3 kolejki lega')}</div>`);
}

// items: [{ name, value, text, tip }]
export function columns(items, axis) {
  const W = 340, H = 170, top = 20, base = H - 36, max = Math.max(...items.map(i => i.value), 1), step = W / items.length, w = Math.min(step - 4, 44);
  return figure(`<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Wykres: ${axis}">
    ${items.map((it, i) => {
      const h = (it.value / max) * (base - top), cx = step * (i + 0.5), r = Math.min(4, h), l = cx - w / 2;
      return `<g class="col" tabindex="0" data-tip="${it.tip}"><rect class="hitbox" x="${step * i}" y="0" width="${step}" height="${H - 16}"/>
        <path fill="${GREEN}" d="M${l} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>
        <text class="v" x="${cx}" y="${base - h - 6}" text-anchor="middle">${it.text}</text><text x="${cx}" y="${base + 15}" text-anchor="middle">${it.name}</text></g>`;
    }).join('')}<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--line)"/><text x="${W / 2}" y="${H - 3}" text-anchor="middle">${axis}</text></svg>`, 'Dotknij słupka, żeby zobaczyć szczegóły.');
}

// Tarcza jako mapa: im jaśniejsze pole, tym częściej trafiane.
// Rzuty w pojedynczą bez podanej części (starsze, z klawiatury) dzielimy po połowie na obie części, a opis mówi o nich osobno.
const RAMP = [0, 1, 2, 3, 4, 5].map(i => `var(--r${i})`);
export function board(regions, darts) {
  const vague = Object.entries(regions).reduce((a, [d, n]) => a + (/^S\d+$/.test(d) && d !== 'S25' ? n : 0), 0);
  const heat = d => (regions[d] || 0) + (/[io]$/.test(d) ? (regions[d.slice(0, -1)] || 0) / 2 : 0);
  const max = Math.max(1, heat('S25'), heat('D25'), ...ORDER.flatMap(n => [`S${n}i`, `S${n}o`, 'T' + n, 'D' + n].map(heat)));
  const color = n => (n ? RAMP[Math.max(1, Math.ceil(Math.sqrt(n / max) * 5))] : RAMP[0]);
  const pt = (r, deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`; };
  const names = { S: 'Pojedyncza', D: 'Podwójna', T: 'Potrójna' }, parts = { i: ' przy środku', o: ' przy podwójnej', '': '' };
  const attrs = (d, name) => { const n = regions[d] || 0, old = /[io]$/.test(d) ? regions[d.slice(0, -1)] || 0 : 0; return `class="bed" fill="${color(heat(d))}" data-tip="${name}: ${n} z ${darts} lotek, ${perc((n / darts) * 100)}${old ? `. Bez podanej części: ${old}` : ''}"`; };
  const bed = (n, i, r1, r2, m, part = '') => { const a = i * 18 - 9, b = a + 18; return `<path ${attrs(m + n + part, `${names[m]} ${n}${parts[part]}`)} d="M${pt(r1, a)}L${pt(r2, a)}A${r2} ${r2} 0 0 1 ${pt(r2, b)}L${pt(r1, b)}A${r1} ${r1} 0 0 0 ${pt(r1, a)}z"/>`; };
  return figure(`<svg viewBox="-170 -170 340 340" role="group" aria-label="Mapa trafień na tarczy">
    ${ORDER.map((n, i) => bed(n, i, 25, 82, 'S', 'i') + bed(n, i, 82, 98, 'T') + bed(n, i, 98, 128, 'S', 'o') + bed(n, i, 128, 144, 'D') + `<text transform="translate(${pt(158, i * 18)})" dy="5" text-anchor="middle" style="font-size:14px;fill:var(--ink)">${n}</text>`).join('')}
    <circle r="25" ${attrs('S25', 'Zewnętrzny bull (25)')}/><circle r="12" ${attrs('D25', 'Środek (50)')}/></svg>`,
  'Dotknij pola, żeby zobaczyć liczbę trafień.',
  `<div class="legend"><span><svg viewBox="0 0 72 12" style="width:72px;height:12px">${RAMP.map((c, i) => `<rect x="${i * 12}" width="11" height="12" fill="${c}"/>`).join('')}</svg>rzadko do często</span></div>${vague ? `<p class="note">Pojedyncze bez podanej części pola: ${vague} z ${darts} lotek. To starsze rzuty i te wpisane z klawiatury, na mapie podzielone po połowie.</p>` : ''}`);
}
