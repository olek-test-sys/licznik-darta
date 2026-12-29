import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, checkout, points, isDouble, isValidDart } from '../docs/engine.js';
import { compute, lastThree, forget } from '../docs/stats.js';

const base = { start: 501, doubleIn: false, doubleOut: true, mode: 'legs', legs: 1, sets: 1 };
const mk = (darts, cfg = {}, n = 2) => ({ cfg: { ...base, ...cfg }, startedAt: 0, darts: darts.trim() ? darts.trim().split(/\s+/) : [],
  players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })) });
const T = 'T20 T20 T20 ', M = 'M M M ';

test('odejmowanie i zmiana gracza po 3 lotkach', () => {
  const s = replay(mk('T20 5 D16'.replace('5', 'S5')));
  assert.deepEqual(s.scores, [404, 501]); assert.equal(s.turn, 1);
});
test('lotka 9: 501 zamknięte podwójną', () => {
  const s = replay(mk(T + M + T + M + 'T20 T19 D12'));
  assert.equal(s.finished, true); assert.equal(s.winner, 0);
});
test('fura: poniżej zera, 1 i zero bez podwójnej', () => {
  const at40 = 'T20 T20 T20 M M M T19 S20 S4 M M M '; // 301-180-81=40
  for (const d of ['T20', 'S19 S20', 'S20 S20']) {
    const s = replay(mk(at40 + d, { start: 301 }));
    assert.equal(s.scores[0], 40, d); assert.equal(s.turn, 1, d); assert.equal(s.leg.visits.at(-1).bust, true, d);
  }
});
test('fura przerywa kolejkę i oddaje punkty z całej kolejki', () => {
  const s = replay(mk('T20 T20 T20 M M M S20 S20 T20 M M M S1 T20', { start: 301 }));
  assert.equal(s.scores[0], 21); assert.equal(s.turn, 1);
});
test('koniec dowolny: 1 zostaje w grze, zero dowolną lotką wygrywa', () => {
  const pre = T + M + 'T20 T20 M ' + M; // 301-180-120=1
  const c = { start: 301, doubleOut: false };
  assert.equal(replay(mk(pre, c)).scores[0], 1);
  assert.equal(replay(mk(pre + 'S1', c)).finished, true);
  assert.equal(replay(mk(pre + 'S2', c)).scores[0], 1);
});
test('środek (50) kończy lega jako podwójna, 25 nie', () => {
  const pre = T + M + 'T19 S14 M ' + M; // 301-180-71=50
  assert.equal(replay(mk(pre + 'D25', { start: 301 })).finished, true);
  assert.equal(replay(mk(pre + 'S25 S25', { start: 301 })).scores[0], 50);
});
test('start od podwójnej', () => {
  const s = replay(mk('T20 D10 S5', { doubleIn: true }));
  assert.equal(s.scores[0], 476);
  assert.equal(replay(mk(T, { doubleIn: true })).scores[0], 501);
});
const WIN = 'T20 T20 T20 T20 S11 D25 '; // 301 w 6 lotkach, 1 gracz
test('legi na zmianę, sety i zerowanie legów', () => {
  const c = { start: 301, mode: 'sets', legs: 2, sets: 2 };
  let s = replay(mk(WIN.slice(0, 12) + M + WIN.slice(12), c));
  assert.equal(s.justWonLeg, true); assert.equal(s.turn, 1); assert.deepEqual(s.legsWon, [1, 0]);
  s = replay(mk(WIN.slice(0, 12) + M + WIN.slice(12) + M + WIN.slice(0, 12) + M + WIN.slice(12), c));
  assert.deepEqual(s.setsWon, [1, 0]); assert.deepEqual(s.legsWon, [0, 0]);
  assert.equal(s.turn, 1, 'drugi set zaczyna drugi gracz'); assert.equal(s.finished, false);
});
test('cofnięcie ostatniej lotki przywraca poprzedni stan także po legu', () => {
  const m = mk(WIN, { start: 301, legs: 2 }, 1);
  m.darts.pop();
  const s = replay(m); assert.equal(s.scores[0], 50); assert.equal(s.visit.darts.length, 2);
});
test('podpowiedzi zamknięć: poprawne dla każdego wyniku, brak dla niemożliwych', () => {
  const none = [];
  for (let r = 2; r <= 180; r++) {
    const c = checkout(r, 3);
    if (!c) { none.push(r); continue; }
    assert.equal(c.reduce((a, d) => a + points(d), 0), r); assert.ok(isDouble(c.at(-1))); assert.ok(c.every(isValidDart));
  }
  assert.deepEqual(none.filter(r => r <= 170), [159, 162, 163, 165, 166, 168, 169]);
  assert.equal(none.filter(r => r > 170).length, 10);
  assert.deepEqual(checkout(40, 1), ['D20']); assert.equal(checkout(41, 1), null);
  assert.equal(checkout(1, 3), null); assert.deepEqual(checkout(1, 3, false), ['S1']);
});
test('średnie: pierwsze 3 kolejki i wszystkie, fura jako zero', () => {
  const m = mk('S20 S20 S5 S20 S5 S1 S20 S20 S20 S5 S5 S5 S20', {}, 1); // 45, 26, 60, 15 i kolejka w toku
  const r = compute([{ match: m, p: 0 }]);
  assert.ok(Math.abs(r.firstAvg - 131 / 3) < 1e-9); assert.equal(r.avg, 146 / 4); assert.equal(r.visits, 4);
});
test('podwójne: próby, trafienia i najlepsza podwójna', () => {
  // zostaje 40: 5 pudeł, potem D20
  const m = mk(T + 'T19 S20 S4 ' + M + 'M M D20', { start: 301 }, 1);
  const r = compute([{ match: m, p: 0 }]);
  assert.equal(r.attempts, 6); assert.equal(r.doubleHits, 1); assert.equal(r.bestDouble.target, 20);
  assert.equal(r.highCheckout, 40); assert.equal(r.variants[0].best, 12); assert.equal(r.chancePct, 100);
  const off = compute([{ match: { ...m, cfg: { ...m.cfg, doubleOut: false } }, p: 0 }]);
  assert.equal(off.attempts, 0);
});
test('przy 50 próba liczy się tylko po trafieniu w bull', () => {
  const pre = T + 'T19 S14 M ';
  assert.equal(compute([{ match: mk(pre + 'S10', { start: 301 }, 1), p: 0 }]).attempts, 0);
  assert.equal(compute([{ match: mk(pre + 'S25 M M', { start: 301 }, 1), p: 0 }]).attempts, 1);
});
test('ostatnie 3 lotki: krocząco, osobno dla gracza, fura i start od podwójnej jako 0', () => {
  assert.equal(lastThree(mk('S20 S5'), 0), null);
  assert.equal(lastThree(mk('S20 S5 S1 T20 T20 T20 S10'), 0), 16);
  assert.equal(lastThree(mk('S20 S5 S1 T20 T20 T20 S10'), 1), 180);
  assert.equal(lastThree(mk('T20 D10 S5', { doubleIn: true }), 0), 25);
  assert.equal(lastThree(mk(T + 'T20 T20 S20', { start: 301 }, 1), 0), 20); // dwie lotki fury i 20
});
test('czyszczenie gracza nie rusza statystyk pozostałych', () => {
  const m = mk('S20 S5 S1 T20 T20 T20'), solo = mk('S1 S1 S1', {}, 1);
  const h = forget([m, solo], 'p0');
  assert.equal(h.length, 1); assert.deepEqual(h[0].players.map(p => p.id), [null, 'p1']);
  assert.equal(compute([{ match: h[0], p: 1 }]).avg, 180); assert.equal(m.players[0].id, 'p0');
});
test('rozkład kolejek i średnia według numeru kolejki', () => {
  const r = compute([{ match: mk('S20 S20 S5 S20 S5 S1 T20 T20 T20', {}, 1), p: 0 }]);
  assert.deepEqual(r.spread.map(x => x.n), [0, 1, 1, 0, 0, 1]);
  assert.deepEqual(r.byVisit.map(x => x.avg), [45, 26, 180]); assert.equal(r.regions.S20, 3);
});
test('tarcza: punkt dotknięcia daje właściwe pole', async () => {
  const { dartAt, ORDER } = await import('../docs/dartboard.js');
  assert.equal(dartAt(0, 0), 'D25'); assert.equal(dartAt(0, 28), 'S25'); assert.equal(dartAt(0, -151), null);
  ORDER.forEach((n, i) => { for (const off of [-8.5, 0, 8.5]) for (const [r, m, part = ''] of [[32, 'S', 'i'], [69, 'S', 'i'], [73, 'T'], [97, 'T'], [101, 'S', 'o'], [127, 'S', 'o'], [131, 'D'], [148, 'D']]) {
    const a = ((i * 18 + off) * Math.PI) / 180;
    assert.equal(dartAt(r * Math.sin(a), -r * Math.cos(a)), m + n + part);
  } });
  assert.equal(dartAt(85, 0), 'T6'); assert.equal(dartAt(0, 85), 'T3'); assert.equal(dartAt(-85, 0), 'T11');
});
test('bot trzyma ustawioną średnią i nie rzuca niemożliwych lotek', async () => {
  const { botDart } = await import('../docs/bot.js');
  let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const level of [20, 35, 60]) {
    const picks = [];
    for (let g = 0; g < 60; g++) {
      const m = mk('', { legs: 1 }, 1); let st = replay(m);
      while (!st.finished) { const d = botDart(st, m.cfg, level, undefined, rnd); assert.ok(isValidDart(d)); m.darts.push(d); st = replay(m); }
      picks.push({ match: m, p: 0 });
    }
    const { avg } = compute(picks); assert.ok(Math.abs(avg - level) < level * 0.12, `${level}: ${avg}`);
  }
});
test('bot gra także od podwójnej i z dowolnym końcem', async () => {
  const { botDart } = await import('../docs/bot.js');
  let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const cfg of [{ start: 301, doubleIn: true }, { start: 301, doubleOut: false }]) {
    const m = mk('', cfg, 2); let st = replay(m), n = 0;
    while (!st.finished && n++ < 3000) { m.darts.push(botDart(st, m.cfg, 30, 20, rnd)); st = replay(m); }
    assert.equal(st.finished, true);
  }
});
test('trening: pola po 3 lotki, trafienia i najlepsza runda', async () => {
  const { drillTarget, drillDone, drillStats, okDrill } = await import('../docs/training.js');
  const d = { id: 'a', player: 'x', at: 1, mode: 'all', target: 20, hits: '100' + '0'.repeat(57) + '011' };
  assert.equal(drillTarget(d, 0), 1); assert.equal(drillTarget(d, 3), 2); assert.equal(drillTarget(d, 62), 25);
  assert.ok(drillDone(d)); assert.ok(okDrill(d)); assert.ok(!okDrill({ ...d, hits: '2' }));
  const s = drillStats([d, { ...d, id: 'b', mode: 'one', hits: '1010' }, { ...d, id: 'c', player: 'y' }], 'x');
  assert.equal(s.attempts, 67); assert.equal(s.hits, 5); assert.equal(s.best, 3); assert.equal(s.rounds.length, 1);
  const t20 = s.targets.find(t => t.target === 20); assert.equal(t20.attempts, 7); assert.equal(t20.hits, 2);
});

test('bot trzyma naraz średnią i skuteczność podwójnych', async () => {
  const { botDart } = await import('../docs/bot.js');
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const [level, dbl] of [[30, 8], [30, 50], [50, 25]]) {
    const picks = [];
    for (let g = 0; g < 80; g++) {
      const m = mk('', {}, 1); let st = replay(m);
      while (!st.finished) { m.darts.push(botDart(st, m.cfg, level, dbl, rnd)); st = replay(m); }
      picks.push({ match: m, p: 0 });
    }
    const r = compute(picks);
    assert.ok(Math.abs(r.avg - level) < level * 0.12, `średnia ${level}: ${r.avg}`);
    assert.ok(Math.abs(r.doublePct - dbl) < Math.max(3, dbl * 0.25), `podwójne ${dbl}: ${r.doublePct}`);
  }
});
test('32 i D16 kończy lega, najwięcej trafień jest na czele podwójnych', () => {
  const m = mk(T + 'T20 S20 S9 D16', { start: 301 }, 1); // 301-180-89=32
  assert.equal(replay(m).finished, true);
  const d2 = mk(T + 'T20 S20 S19 S18 D2', { start: 301 }, 1); // 121-99=22, 22-18=4, D2 za pierwszym razem
  const d16 = mk(T + 'T20 S20 S9 M D16', { start: 301 }, 1);
  const r = compute([d2, d16, { ...d16 }].map(match => ({ match, p: 0 })));
  assert.equal(r.bestDouble.target, 16); assert.equal(r.doubles[0], r.bestDouble); assert.equal(r.bestDouble.hits, 2);
});

test('zamknięcia pod gracza: jego podwójna, nigdy dłuższa droga, poprawne dla każdego wyniku', async () => {
  const { ownDoubles, ownCheckout } = await import('../docs/engine.js');
  const d = (target, hits, attempts) => ({ target, hits, attempts });
  assert.equal(ownDoubles([d(16, 3, 10)]), null, 'za mało prób');
  const own = ownDoubles([d(20, 1, 20), d(16, 8, 25), d(8, 1, 10), d(10, 0, 12)]);
  assert.deepEqual(checkout(52, 3), ['S12', 'D20']); assert.deepEqual(ownCheckout(52, 3, own), ['S20', 'D16']);
  assert.deepEqual(ownCheckout(40, 3, own), ['D20']); assert.deepEqual(ownCheckout(52, 3, null), checkout(52, 3));
  for (let r = 2; r <= 180; r++) for (const n of [1, 2, 3]) {
    const a = checkout(r, n), b = ownCheckout(r, n, own);
    assert.equal(!a, !b, `${r}/${n}`); if (!a) continue;
    assert.ok(b.length <= a.length); assert.equal(b.reduce((x, y) => x + points(y), 0), r); assert.ok(isDouble(b.at(-1)));
  }
});
test('podsumowanie meczu: porównanie, rekordy i próg 3 meczów', async () => {
  const { review } = await import('../docs/progress.js');
  const at = (id, darts, cfg) => ({ ...mk(darts, { start: 301, ...cfg }, 1), id });
  const weak = 'S20 S20 S20 T20 S20 S5 S20 S20 S20 S20 S1 S15 D10', strong = T + 'T20 S20 S1 D20'; // 180, 81, D20
  const h = ['a', 'b', 'c'].map(x => at(x, weak)), best = at('d', strong);
  assert.equal(replay(best).finished, true);
  assert.equal(review(best, 'p0', h.slice(1)).missing, 1); assert.equal(review(best, 'p0', h.slice(1)).usual, null);
  assert.equal(review(best, 'p0', [...h.slice(1), at('e', weak, { start: 501 })]).missing, 1, '501 nie miesza się z 301');
  const r = review(best, 'p0', [...h, best]);
  assert.ok(r.now.avg > r.usual.avg); assert.ok(r.records.some(x => x.kind === 'visit' && x.value === 180)); assert.ok(r.records.some(x => x.kind === 'avg'));
  assert.deepEqual(review(at('f', weak), 'p0', h).records, [], 'wyrównanie to nie rekord');
});
test('miesiąc do miesiąca i cel', async () => {
  const { months, goalNow, okGoal } = await import('../docs/progress.js');
  const day = (y, m, d) => new Date(y, m, d, 12).getTime(), on = (at, darts) => ({ ...mk(darts, {}, 1), startedAt: at });
  const ms = [on(day(2026, 10, 30), 'M M M'), on(day(2026, 11, 1), 'S20 S20 S20'), on(day(2026, 11, 31), 'S20 S20 S20'), on(day(2027, 0, 1), 'T20 T20 T20')];
  const r = months(ms, 'p0', new Date(2027, 0, 15));
  assert.equal(r.prev.matches, 2); assert.equal(r.prev.s.avg, 60); assert.equal(r.cur.s.avg, 180); assert.equal(r.cur.leg, null);
  assert.equal(goalNow('avg', ms, 'p0'), 75); assert.equal(goalNow('dbl', ms, 'p0'), null);
  assert.ok(okGoal({ kind: 'avg', value: 45 })); for (const g of [null, { kind: 'x', value: 45 }, { kind: 'avg', value: 900 }, { kind: 'toString', value: 1 }]) assert.ok(!okGoal(g));
});
test('poprawianie lotki: zwykła zmiana, fura, zamknięcie i brakujące lotki', async () => {
  const { amend } = await import('../docs/engine.js');
  const ds = s => s.trim().split(/\s+/);
  let m = mk(T + 'S20 S5 S1 S20'), r = amend(m, 0, 1, 'S20');
  assert.deepEqual(r, { darts: ds('T20 S20 T20 S20 S5 S1 S20'), dropped: 0, added: 0, won: false });
  const to40 = 'T20 T20 T20 M M M T19 S20 S4 M M M '; // 301 -> 40
  m = mk(to40 + 'S20 S4 S2 S20 S20 S20', { start: 301 });
  r = amend(m, 4, 0, 'D20'); // zamknięcie usuwa wszystko po nim
  assert.equal(r.won, true); assert.equal(r.dropped, 5); assert.equal(replay({ ...m, darts: r.darts }).winner, 0);
  r = amend(m, 4, 0, 'T20'); // fura w pierwszej lotce: znikają dwie lotki tej kolejki, rzuty rywala zostają jego
  assert.equal(r.dropped, 2); assert.deepEqual(replay({ ...m, darts: r.darts }).scores, [40, 241]);
  m = mk(to40 + 'T20 S20 S20 S20', { start: 301 }); // wpisana fura, której nie było
  r = amend(m, 4, 0, 'S20');
  assert.equal(r.added, 2); assert.deepEqual(replay({ ...m, darts: r.darts }).scores, [20, 241]);
  r = amend(mk(to40 + 'T20', { start: 301 }), 4, 0, 'S20'); // nikt jeszcze nie rzucał: gracz kończy swoją kolejkę
  assert.equal(r.added, 0); assert.equal(replay({ ...m, darts: r.darts }).turn, 0);
});
test('poprawianie: losowe zmiany nie przenoszą lotek do innego gracza', async () => {
  const { amend, visitsOf } = await import('../docs/engine.js'), { botDart } = await import('../docs/bot.js');
  let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  for (let t = 0; t < 150; t++) {
    const m = mk('', { start: 301, legs: 3 }); const n = 5 + Math.floor(rnd() * 70);
    for (let i = 0; i < n; i++) m.darts.push(botDart(replay(m), m.cfg, 40, 20, rnd));
    const st = replay(m), all = visitsOf(st), mine = all.filter(v => st.leg.visits.includes(v) || v === st.visit);
    if (st.finished || !mine.length) continue;
    const v = all.indexOf(pick(mine)), i = Math.floor(rnd() * all[v].darts.length), d = pick(['M', 'S20', 'T20', 'D16', 'D20', 'S1', 'D25']);
    const r = amend(m, v, i, d), after = visitsOf(replay({ ...m, darts: r.darts }));
    assert.equal(r.darts.length, m.darts.length - r.dropped + r.added);
    assert.deepEqual(after.slice(0, v).map(x => x.darts), all.slice(0, v).map(x => x.darts));
    after.forEach((x, k) => { assert.equal(x.p, all[k].p); if (k !== v) assert.ok(x.darts.every((y, j) => y === (all[k].darts[j] ?? 'M'))); });
    if (!r.won) assert.equal(after.length, all.length);
  }
});
test('uciekające lotki, fazy lega i szanse', async () => {
  const { missKind } = await import('../docs/stats.js');
  assert.deepEqual(['M', 'S16', 'T16', 'S8', 'D7', 'S20'].map(d => missKind(16, d)), ['out', 'single', 'other', 'near', 'near', 'other']);
  const s = compute([{ match: mk('T20 T20 T20 T19 S20 S4 M S8 D16', { start: 301 }, 1), p: 0 }]);
  const d20 = s.doubles.find(x => x.target === 20), d16 = s.doubles.find(x => x.target === 16);
  assert.deepEqual(d20.miss, { single: 0, out: 1, near: 0, other: 1 }); assert.equal(d16.hits, 1);
  assert.deepEqual(s.phases, [180, 81, 40]); assert.equal(s.firstLeg, null);
  assert.deepEqual(s.finishes.map(f => [f.n, f.won]), [[1, 1], [0, 0], [1, 0]]);
});
test('część pojedynczego pola nie zmienia gry, a statystyki ją rozróżniają', async () => {
  const { label, sector } = await import('../docs/engine.js'), { missKind } = await import('../docs/stats.js'), { board } = await import('../docs/charts.js');
  for (const d of ['S20i', 'S1o', 'S20', 'S25', 'D25']) assert.ok(isValidDart(d), d);
  for (const d of ['S25i', 'T20i', 'D5o', 'S21i', 'S20x', 'S0o']) assert.ok(!isValidDart(d), d);
  assert.equal(label('S20i'), '20'); assert.equal(points('S19o'), 19); assert.equal(sector('S7o'), 7); assert.equal(missKind(16, 'S16o'), 'single');
  const plain = 'S20 T20 S5 S1 S20 S20 S20 S20 S20', parts = 'S20i T20 S5o S1o S20o S20i S20 S20o S20i';
  const a = compute([{ match: mk(plain, {}, 1), p: 0 }]), b = compute([{ match: mk(parts, {}, 1), p: 0 }]);
  assert.deepEqual({ ...a, regions: 0 }, { ...b, regions: 0 });
  assert.deepEqual(b.regions, { S20i: 3, T20: 1, S5o: 1, S1o: 1, S20o: 2, S20: 1 });
  const svg = board(b.regions, b.darts);
  assert.match(svg, /Pojedyncza 20 przy środku: 3 z 9 lotek, 33%\. Bez podanej części: 1"/); assert.match(svg, /Pojedyncza 5 przy podwójnej: 1 z 9 lotek, 11%"/);
  assert.match(svg, /bez podanej części pola: 1 z 9/); assert.doesNotMatch(board({ S20i: 1 }, 1), /bez podanej części/);
});
test('skuteczność potrójnej 20 liczy tylko rzuty, przy których T20 ma sens', async () => {
  const { accuracy } = await import('../docs/stats.js');
  const s = compute([{ match: mk('T20 S20i M T20 T20 T20 T20 S1 D20', {}, 1), p: 0 }]); // 501-80-180 = 241, potem 181, 180, 140
  assert.deepEqual(s.t20, { hits: 5, n: 9, pct: 500 / 9 });
  const at = (start, darts, extra = {}) => compute([{ match: mk(darts, { start, ...extra }, 1), p: 0 }]).t20.n;
  assert.equal(at(62, 'S1 S1 S1'), 1); assert.equal(at(61, 'S1 S1 S1'), 0); assert.equal(at(60, 'S1 S1 S1', { doubleOut: false }), 1);
  assert.equal(at(301, 'D20 T20 S1', { doubleIn: true }), 2); assert.equal(at(301, 'S20 S20 S20', { doubleIn: true }), 0);
  const v = replay(mk('T20 T20 T20 T20 T20 T20 T20 T19 D11 S5 S5 S5', { start: 501 }, 1)).legs[0].visits;
  assert.deepEqual(accuracy([]).doubles, { hits: 0, n: 0, pct: null }); assert.ok(accuracy(v).t20.hits === 7);
});
test('trening zamknięć: próby, fura, powrót wyniku i limit kolejek', async () => {
  const { replayClosing, closingStats, okClosing } = await import('../docs/closing.js'), { drillStats } = await import('../docs/training.js');
  const plan = [32, 40, 16, 20, 24, 8, 36, 12, 4, 50], d = (darts, x = {}) => ({ id: 'a', player: 'x', at: 1, kind: 'close', mode: 'auto', level: 1, plan, darts: darts.split(' ').filter(Boolean), ...x });
  let r = replayClosing(d('S16i M D8')); assert.ok(r.tries[0].closed); assert.equal(r.cur.score, 40);
  assert.deepEqual(r.tries[0].attempts, [{ target: 16, hit: false }, { target: 8, hit: false }, { target: 8, hit: true }]);
  r = replayClosing(d('S16 S15')); assert.equal(r.cur.left, 32); assert.ok(r.cur.visits[0].bust); assert.deepEqual(r.visit, []); // zostaje 1
  r = replayClosing(d('S16 S16')); assert.equal(r.cur.left, 32); // zero bez podwójnej to też fura
  const miss = Array(9).fill('M').join(' ');
  r = replayClosing(d(miss)); assert.equal(r.tries.length, 1); assert.ok(!r.tries[0].closed); assert.equal(r.cur.score, 40); assert.equal(r.plan[2], 32);
  r = replayClosing(d(Array(90).fill('M').join(' '))); assert.ok(r.done); assert.equal(r.tries.length, 10); assert.equal(r.closed, 0);
  assert.ok(Math.max(...r.tries.map(t => r.tries.filter(x => x.score === t.score).length)) <= 2);
  assert.equal(replayClosing(d(miss, { mode: 'one' })).plan[2], 16);
  const full = d('D16 D20 D8 D10 D12 D4 D18 ' + Array(27).fill('M').join(' ')), s = closingStats([full], 'x');
  assert.deepEqual([s.rounds[0].closed, s.level, s.tries, s.closed], [7, 2, 10, 7]); assert.equal(s.hits, 7); assert.equal(closingStats([full], 'y').tries, 0);
  assert.ok(okClosing(full)); assert.ok(!okClosing({ ...full, plan: [169] })); assert.ok(!okClosing({ ...full, darts: ['X1'] })); assert.equal(drillStats([full], 'x').attempts, 0);
});
test('trening zamknięć: plan rundy pasuje do poziomu i statystyk gracza', async () => {
  const { makePlan, canClose, ranked } = await import('../docs/closing.js');
  assert.ok(canClose(170) && canClose(2)); assert.ok(!canClose(169) && !canClose(1) && !canClose(32.5) && !canClose(NaN));
  assert.deepEqual(ranked([]).list.slice(0, 3), [16, 20, 8]);
  const mine = [{ target: 18, attempts: 40, hits: 16 }, { target: 6, attempts: 30, hits: 9 }, { target: 16, attempts: 60, hits: 2 }, { target: 20, attempts: 60, hits: 2 }], best = ranked(mine).list.slice(0, 3).map(x => x * 2);
  assert.ok(best.includes(36) && best.includes(12) && !best.includes(32));
  const inside = { 1: n => best.includes(n), 3: n => n > 40 && n <= 60, 4: n => n > 60 && n <= 100 };
  for (let k = 0; k < 200; k++) for (const level of [1, 2, 3, 4]) {
    const p = makePlan(level, mine); assert.equal(p.length, 10); assert.ok(p.every(canClose));
    if (inside[level]) { assert.ok(inside[level](p[0])); assert.equal(p.filter(inside[level]).length, 7); }
    assert.equal(p.filter(n => n > 40).length, { 1: 1, 2: 1, 3: 8, 4: 8 }[level]);
  }
});

test('kamera: pole z punktu na obrazie widzianym pod kątem', async () => {
  const { CORNERS, homography, project, fieldAt, goodCorners } = await import('../docs/vision.js');
  const img = [[620, 200], [900, 520], [560, 800], [330, 430]];
  assert.ok(goodCorners(img)); assert.ok(!goodCorners([img[1], img[0], img[2], img[3]]));
  const mm = CORNERS.map(c => c.mm), to = homography(mm, img), back = homography(img, mm);
  for (const [p, d] of [[[0, 0], 'D25'], [[0, -103], 'T20'], [[0, -166], 'D20'], [[103, 0], 'T6'], [[0, 130], 'S3o'], [[-60, 0], 'S11i'], [[0, 180], 'M']]) assert.equal(fieldAt(project(back, project(to, p))), d);
});
test('kamera: wykrywa trzy lotki, wyjęcie i przesunięcie telefonu', async () => {
  const { createWatcher } = await import('../docs/vision.js');
  const N = 128 * 128, frame = (k, off = 0) => Uint8Array.from({ length: N }, (_, i) => 80 + off + (i % 2000 < k * 30 && i % 2000 >= 0 && i < 12000 ? 90 : 0));
  const w = createWatcher(), feed = (f, n = 6) => Array.from({ length: n }, () => w.feed(f)).filter(Boolean);
  assert.deepEqual(feed(frame(0)), []);
  assert.deepEqual(feed(frame(0, 10)), []); // sama zmiana światła
  for (const k of [1, 2, 3]) assert.deepEqual(feed(frame(k)), ['dart']);
  assert.deepEqual(feed(frame(0)), ['clean']); assert.equal(w.darts, 0);
  assert.deepEqual(feed(frame(1)), ['dart']); w.visitDone(); w.rebase();
  assert.deepEqual(feed(frame(1)), []); assert.deepEqual(feed(frame(0)), ['clean']);
  assert.deepEqual(feed(frame(1)), ['dart']); w.visitDone(); w.rebase(); // lotki wyjęte zaraz po dotknięciu telefonu
  assert.deepEqual(feed(frame(0)), ['clean']); assert.deepEqual(feed(frame(1)), ['dart']); assert.deepEqual(feed(frame(0)), ['clean']);
  assert.deepEqual(feed(Uint8Array.from({ length: N }, (_, i) => (i % 2 ? 200 : 20)), 12), ['moved']);
});
test('zdjęcia: archiwum ZIP ma poprawne sumy i spis plików', async () => {
  const { zip, crc32 } = await import('../docs/photos.js');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const b = new DataView(await (await zip([{ name: 'a.txt', data: new Blob(['abc']) }, { name: 'b.txt', data: new Blob(['']) }])).arrayBuffer());
  assert.equal(b.getUint32(b.byteLength - 22, true), 0x06054b50); assert.equal(b.getUint16(b.byteLength - 12, true), 2);
  assert.equal(b.getUint32(b.getUint32(b.byteLength - 6, true), true), 0x02014b50);
});

test('kamera: zauważa małą lotkę mimo szumu i wskazuje jej miejsce', async () => {
  const { createWatcher } = await import('../docs/vision.js');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const frame = dart => Uint8Array.from({ length: 128 * 128 }, (_, i) => { const x = i % 128, y = Math.floor(i / 128); return 90 + rnd() * 14 + (dart && x >= 80 && x < 87 && y >= 40 && y < 47 ? 60 : 0); });
  const w = createWatcher(), feed = (d, n) => Array.from({ length: n }, () => w.feed(frame(d))).filter(Boolean);
  assert.deepEqual(feed(false, 100), []); assert.deepEqual(feed(true, 5), ['dart']);
  assert.ok(Math.abs(w.spot.x - 83.5) <= 1 && Math.abs(w.spot.y - 43.5) <= 1 && w.spot.side <= 8);
  assert.deepEqual(feed(false, 5), ['clean']);
});
