// Porównania z własną formą: podsumowanie po meczu, miesiąc do miesiąca i cel gracza.
import { compute } from './stats.js';

export const MIN_BEFORE = 3; // od tylu wcześniejszych meczów porównanie ma sens
export const FORM = 10; // "zwykle" i cel liczą się z tylu ostatnich meczów

const has = (m, id) => m.players.some(p => p.id === id);
export const ofPlayer = (matches, id) => compute(matches.filter(m => has(m, id)).map(match => ({ match, p: match.players.findIndex(p => p.id === id) })));

// Mecz na tle poprzednich tego samego rodzaju (301 osobno, 501 osobno)
export function review(match, id, history) {
  const now = ofPlayer([match], id), before = history.filter(m => m.id !== match.id && has(m, id));
  const same = before.filter(m => m.cfg.start === match.cfg.start && m.cfg.doubleOut === match.cfg.doubleOut);
  if (same.length < MIN_BEFORE) return { now, usual: null, missing: MIN_BEFORE - same.length, records: [] };
  const all = ofPlayer(same, id), records = [];
  const beat = (kind, value, old) => { if (value !== null && value > (old ?? 0)) records.push({ kind, value, old }); };
  beat('visit', now.bestVisit, ofPlayer(before, id).bestVisit);
  beat('avg', now.avg, Math.max(...same.map(m => ofPlayer([m], id).avg ?? 0)));
  beat('checkout', now.highCheckout, ofPlayer(before, id).highCheckout);
  const leg = now.variants[0], old = all.variants.find(v => v.name === leg?.name);
  if (leg && old && leg.best < old.best) records.push({ kind: 'leg', value: leg.best, old: old.best });
  return { now, usual: ofPlayer(same.slice(-FORM), id), missing: 0, records };
}

// Bieżący i poprzedni miesiąc kalendarzowy
export function months(matches, id, date = new Date()) {
  const from = k => new Date(date.getFullYear(), date.getMonth() + k, 1).getTime();
  const part = (a, b) => { const ms = matches.filter(m => has(m, id) && m.startedAt >= a && m.startedAt < b); return { at: a, matches: ms.length, s: ofPlayer(ms, id) }; };
  const prev = part(from(-1), from(0)), cur = part(from(0), from(1));
  // lotki na lega porównujemy w jednym rodzaju gry, tym z największą liczbą wygranych legów
  const names = new Map();
  for (const v of [...prev.s.variants, ...cur.s.variants]) names.set(v.name, (names.get(v.name) ?? 0) + v.won);
  const variant = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const leg = x => x.s.variants.find(v => v.name === variant)?.avg ?? null;
  return { prev: { ...prev, leg: leg(prev) }, cur: { ...cur, leg: leg(cur) }, variant };
}

export const GOALS = { avg: { name: 'Średnia', min: 10, max: 100 }, dbl: { name: 'Podwójne', min: 5, max: 80 } };
export const okGoal = g => !!g && Object.hasOwn(GOALS, g.kind) && Number.isFinite(g.value) && g.value >= GOALS[g.kind].min && g.value <= GOALS[g.kind].max;
export function goalNow(kind, matches, id) {
  const s = ofPlayer(matches.filter(m => has(m, id)).slice(-FORM), id);
  return kind === 'avg' ? s.avg : s.doublePct;
}
