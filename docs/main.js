import { replay, checkout, label, isValidDart } from './engine.js';
import { compute, lastThree, forget, MIN_ATTEMPTS } from './stats.js';
import { dartAt, inputBoard } from './dartboard.js';
import { num, perc } from './format.js';
import { trendChart, columns, board } from './charts.js';

const $ = s => document.querySelector(s);
const app = $('#app'), dlg = $('#dlg'), toastEl = $('#toast');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many}`;
const dartsTxt = n => plural(n, 'lotka', 'lotki', 'lotek');

// ---------- dane w telefonie ----------
const load = (k, def) => { try { return JSON.parse(localStorage.getItem('dart.' + k)) ?? def; } catch { return def; } };
const save = (k, v) => {
  try { v === null ? localStorage.removeItem('dart.' + k) : localStorage.setItem('dart.' + k, JSON.stringify(v)); return true; }
  catch { toast('Nie udało się zapisać. Brak miejsca w pamięci.', 'info', 4000); return false; }
};
let players = load('players', [{ id: 'ja', name: 'Ja' }, { id: 'ja2', name: 'Ja 2' }]);
let history = load('history', []);
let current = load('current', null);
let setup = load('setup', { start: 501, doubleIn: false, doubleOut: true, mode: 'legs', legs: 3, sets: 2, seats: ['ja', 'ja2'] });
let filter = { player: setup.seats.find(s => s !== 'guest') ?? 'ja', start: 0, last: 0 };
let mod = 'S', renaming = null;
let input = load('input', 'keys'); // 'keys' albo 'board'

const nameOf = pl => players.find(x => x.id === pl.id)?.name ?? pl.name;
const seatNames = seats => { let g = 0; const many = seats.filter(s => s === 'guest').length > 1; return seats.map(s => (s === 'guest' ? (many ? `Gość ${++g}` : 'Gość') : players.find(p => p.id === s)?.name)); };

// ---------- okienka ----------
let toastTimer;
function toast(text, cls = '', ms = 1100) {
  toastEl.textContent = text; toastEl.className = 'on ' + cls;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.className = cls; }, ms);
}
function openDialog(html, locked = false) {
  dlg.innerHTML = html; dlg.dataset.locked = locked ? '1' : '';
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('cancel', e => { if (dlg.dataset.locked) e.preventDefault(); });
const cancelBtn = '<button class="plain" data-act="close">Anuluj</button>';

// ---------- wygląd ----------
const THEMES = [['klasyczny', 'Klasyczny'], ['granatowy', 'Granatowy'], ['jasny', 'Jasny']];
function applyTheme() {
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

// ---------- nowy mecz ----------
function viewHome() {
  const s = setup, names = seatNames(s.seats);
  const seg = (key, opts, cls = '') => `<div class="seg ${cls}">${opts.map(([v, t]) => `<button data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${s[key] === v}">${t}</button>`).join('')}</div>`;
  const sw = (key, title, note) => `<div class="row"><span>${title}<small>${note}</small></span><button class="switch" role="switch" aria-label="${title}" aria-checked="${s[key]}" data-act="toggle" data-k="${key}"></button></div>`;
  const step = (key, title) => `<div class="row"><span>${title}</span><span class="stepper"><button data-act="step" data-k="${key}" data-v="-1" aria-label="Mniej" ${s[key] <= 1 ? 'disabled' : ''}>−</button><b>${s[key]}</b><button data-act="step" data-k="${key}" data-v="1" aria-label="Więcej" ${s[key] >= 15 ? 'disabled' : ''}>+</button></span></div>`;
  app.innerHTML = `<div class="page">
    <div class="top"><h1>Nowy mecz</h1><button data-act="stats">Statystyki</button></div>
    <section>${seg('start', [[301, '301'], [501, '501']], 'big')}</section>
    <section><h2>Gracze</h2><div class="rows">${names.map((n, i) => `<div class="row"><span>${esc(n)}${i === 0 && names.length > 1 ? '<small>zaczyna</small>' : ''}</span><span class="stepper">${s.seats[i] === 'guest' ? '' : `<button class="plain" data-act="rename" data-v="${esc(s.seats[i])}" aria-label="Zmień nazwę: ${esc(n)}">✎</button>`}${i ? `<button class="plain" data-act="seatUp" data-v="${i}" aria-label="Przesuń wyżej: ${esc(n)}">↑</button>` : ''}${names.length > 1 ? `<button class="plain" data-act="seatDel" data-v="${i}" aria-label="Usuń z meczu: ${esc(n)}">×</button>` : ''}</span></div>`).join('')}
      ${names.length < 4 ? '<button class="row plain" style="border-radius:0" data-act="seatAdd">+ Dodaj gracza</button>' : ''}</div></section>
    <section><h2>Długość meczu</h2><div class="stack">${seg('mode', [['legs', 'Legi'], ['sets', 'Sety']])}
      <div class="rows">${s.mode === 'sets' ? step('sets', 'Do ilu wygranych setów') + step('legs', 'Ile legów wygrywa set') : step('legs', 'Do ilu wygranych legów')}</div></div></section>
    <section><h2>Zasady</h2><div class="rows">${sw('doubleOut', 'Kończenie na podwójnej', s.doubleOut ? 'ostatnia lotka musi trafić w podwójną lub 50' : 'leg kończy dowolna lotka, bez statystyk podwójnych')}${sw('doubleIn', 'Start od podwójnej', s.doubleIn ? 'punkty liczą się od pierwszej podwójnej' : 'punkty liczą się od pierwszej lotki')}</div></section>
    <section><h2>Wygląd</h2><div class="looks">${THEMES.map(([id, name]) => `<button data-act="theme" data-v="${id}" aria-pressed="${document.documentElement.dataset.theme === id}"><span class="mini" data-theme="${id}" aria-hidden="true"><b>501</b><i><u></u><u></u><u></u><u></u></i></span>${name}</button>`).join('')}</div></section>
    <div class="sticky">${current ? `<button class="primary go" data-act="resume">Dokończ mecz ${current.cfg.start}</button>` : ''}<button class="${current ? '' : 'primary go'}" data-act="start">${current ? 'Nowy mecz' : 'Rozpocznij mecz'}</button></div></div>`;
}

// ---------- gra ----------
function viewGame() {
  const nums = Array.from({ length: 20 }, (_, i) => `<button class="n" data-act="hit" data-n="${i + 1}"></button>`).join('');
  app.innerHTML = input === 'board' ? `<div class="game aiming"><div id="board"></div><div id="keys">${inputBoard()}
    <div class="under"><button class="undo" data-act="undo">Cofnij</button><button data-act="hit" data-n="0">Pudło</button><button class="alt" data-act="input" data-v="keys">Klawiatura</button></div></div></div>`
  : `<div class="game"><div id="board"></div><div id="keys" class="pad">
    <button class="dbl third" data-act="mod" data-v="D">Double</button><button class="trb third" data-act="mod" data-v="T">Triple</button><button class="undo" data-act="undo">Cofnij</button>
    ${nums}<button class="w6" data-act="hit" data-n="0">Pudło</button><button data-act="hit" data-n="25">25</button><button data-act="hit" data-n="50">50</button><button class="w6 alt" data-act="input" data-v="board">Tarcza</button></div></div>`;
  mod = 'S'; drawGame();
}
function drawGame() {
  const m = current, st = replay(m), { cfg } = m, multi = m.players.length > 1;
  const score = i => (cfg.mode === 'sets' ? `${st.setsWon[i]} : ${st.legsWon[i]}` : st.finished && i === st.winner ? cfg.legs : st.legsWon[i]);
  const p = st.finished ? st.winner : st.turn, v = st.visit ?? { darts: [] };
  const last = i => st.leg.visits.filter(x => x.p === i).at(-1);
  const mine = compute([{ match: m, p }]);
  const left = 3 - v.darts.length;
  let hint = '';
  if (!st.finished) {
    if (!st.opened[p]) hint = 'Zacznij<b>od podwójnej</b>';
    else { const c = checkout(st.scores[p], left, cfg.doubleOut); if (c) hint = `Zamknięcie<b>${c.map(label).join(' ')}</b>`; }
  }
  $('#board').innerHTML = `<div class="bar"><button data-act="quit">Zakończ</button><span>${cfg.start}, ${cfg.mode === 'sets' ? `set ${st.leg.set + 1}, leg ${st.leg.leg + 1}` : `leg ${st.leg.leg + 1}, do ${cfg.legs}`}</span><button data-act="matchStats">Średnie</button></div>
    ${multi ? `<div class="players">${m.players.map((pl, i) => `<div class="pl ${i === p ? 'on' : ''}"><div><span>${esc(nameOf(pl))}</span><span class="won">${String(score(i)).replaceAll(' ', '')}</span></div><div class="line"><b>${st.scores[i]}</b><span>${last(i) ? (last(i).bust ? 'fura' : '−' + last(i).scored) : ''}</span></div></div>`).join('')}</div>` : ''}
    <div class="now"><div class="who"><span>${esc(nameOf(m.players[p]))}</span><span>${multi ? '' : `${cfg.mode === 'sets' ? 'sety : legi' : 'legi'} ${score(p)}`}</span></div>
      <div class="mid"><div class="rem">${st.scores[p]}</div><div class="hint">${hint}</div></div>
      <div class="slots">${[0, 1, 2].map(i => `<span class="${v.darts[i] ? 'in' : ''}">${v.darts[i] ? label(v.darts[i]) : ''}</span>`).join('')}<span class="sum">${v.darts.length ? '= ' + (v.before - st.scores[p]) : ''}</span></div>
      <div class="live"><span>Ostatnie 3 lotki <b>${lastThree(m, p, st) ?? '–'}</b></span><span>Średnia meczu <b>${num(mine.avg)}</b></span></div></div>`;
  const keys = $('#keys');
  keys.querySelector('.undo').disabled = !m.darts.length;
  if (input === 'board') return st;
  keys.className = 'pad ' + mod;
  keys.querySelectorAll('[data-act=mod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === mod));
  keys.querySelectorAll('.n').forEach(b => { b.textContent = (mod === 'S' ? '' : mod) + b.dataset.n; });
  keys.querySelector('[data-n="25"]').disabled = mod !== 'S';
  keys.querySelector('[data-n="50"]').disabled = mod === 'T';
  return st;
}
const hit = n => throwDart(n === 0 ? 'M' : n === 50 ? 'D25' : n === 25 ? 'S25' : mod + n);
function throwDart(d) {
  if (replay(current).finished) return showWin(replay(current));
  const before = replay(current), player = before.turn;
  current.darts.push(d); save('current', current); mod = 'S';
  navigator.vibrate?.(12);
  const st = drawGame();
  if (st.justWonLeg) return showWin(st);
  const v = st.leg.visits.at(-1);
  if (st.visit.darts.length === 0 && v?.p === player) toast(v.bust ? 'Fura!' : v.scored, v.bust ? 'bust' : '');
}
function summary(m) {
  const all = m.players.map((_, p) => compute([{ match: m, p }]));
  const row = (t, f) => `<tr><td>${t}</td>${all.map(s => `<td>${f(s)}</td>`).join('')}</tr>`;
  return `<table><thead><tr><th></th>${m.players.map(p => `<th>${esc(nameOf(p))}</th>`).join('')}</tr></thead><tbody>
    ${`<tr><td>Ostatnie 3 lotki</td>${m.players.map((_, p) => `<td>${lastThree(m, p) ?? '–'}</td>`).join('')}</tr>`}${row('Pierwsze 3 kolejki', s => num(s.firstAvg))}${row('Wszystkie kolejki', s => num(s.avg))}${m.cfg.doubleOut ? row('Podwójne', s => (s.attempts ? `${s.doubleHits}/${s.attempts}` : '–')) : ''}${row('Najlepsza kolejka', s => s.bestVisit ?? '–')}</tbody></table>`;
}
function showWin(st) {
  const leg = st.legs.filter(l => l.winner !== null).at(-1), w = leg.winner;
  const vs = leg.visits.filter(v => v.p === w), darts = vs.reduce((a, v) => a + v.darts.length, 0);
  const who = esc(nameOf(current.players[w]));
  openDialog(`<h1>${st.finished ? 'Mecz' : st.justWonSet ? 'Set' : 'Leg'} dla: ${who}</h1><p class="note">Zamknięcie ${vs.at(-1).before}, leg w ${darts} ${darts === 1 ? 'lotce' : 'lotkach'}</p>${summary(current)}
    <div class="stack">${st.finished ? '<button class="primary go" data-act="finish">Zapisz mecz</button><button data-act="rematch">Zapisz i zagraj rewanż</button>' : '<button class="primary go" data-act="close">Następny leg</button>'}
    <button class="plain" data-act="undo">Cofnij ostatnią lotkę</button></div>`, st.finished);
}
function archive() {
  if (!current) return true;
  if (current.darts.length && !save('history', [...history, current])) return false;
  if (current.darts.length) history = [...history, current];
  current = null; save('current', null); return true;
}
function startMatch() {
  const names = seatNames(setup.seats), { seats, ...cfg } = setup;
  current = { id: uid(), startedAt: Date.now(), cfg, darts: [], players: seats.map((id, i) => ({ id: id === 'guest' ? null : id, name: names[i] })) };
  save('current', current); navigator.storage?.persist?.();
  go('gra');
}

// ---------- statystyki ----------
function tip(s) {
  if (s.visits < 20) return null;
  if (s.attempts >= 20 && s.doublePct < 10) return `Na jedno trafienie w podwójną potrzebujesz ${s.dartsPerDouble ? `średnio ${num(s.dartsPerDouble)} lotki` : 'na razie ponad 20 lotek'}. Tu najłatwiej skrócić legi.`;
  if (s.firstAvg - s.avg > 6) return 'Na początku lega punktujesz wyraźnie lepiej niż później. Ćwicz końcówki.';
  if (s.missPct > 15) return `${perc(s.missPct)} lotek nie daje punktów. Celuj w środek dużych pól, zanim zaczniesz polować na potrójne.`;
  return null;
}
function viewStats() {
  if (!players.some(p => p.id === filter.player)) filter.player = players[0]?.id;
  let ms = [...history, ...(current ? [current] : [])].filter(m => m.players.some(p => p.id === filter.player) && (!filter.start || m.cfg.start === filter.start));
  if (filter.last) ms = ms.slice(-filter.last);
  const s = compute(ms.map(match => ({ match, p: match.players.findIndex(p => p.id === filter.player) })));
  const chip = (k, v, t) => `<button data-act="filter" data-k="${k}" data-v="${esc(v)}" aria-pressed="${filter[k] === v}">${esc(t)}</button>`;
  const kv = (k, v, note = '') => `<div class="row kv"><span>${k}${note ? `<small>${note}</small>` : ''}</span><b>${v}</b></div>`;
  const b = s.bestDouble, dn = t => (t === 25 ? '50' : 'D' + t), advice = tip(s);
  const body = !s.visits ? '<p class="note">Brak danych dla tego wyboru. Rozegraj mecz, a statystyki pojawią się tutaj.</p>' : `
    <section class="hero"><div class="cream"><b>${num(s.firstAvg)}</b><small>średnia z 3 pierwszych kolejek lega</small></div><div class="cream"><b>${num(s.avg)}</b><small>średnia ze wszystkich kolejek</small></div>
      <div class="best"><div><b>${perc(s.doublePct)}</b><small>skuteczność na podwójnych${s.attempts ? `, ${s.doubleHits} z ${plural(s.attempts, 'próby', 'prób', 'prób')}` : ''}</small></div>
      <div><b>${b ? dn(b.target) : '–'}</b><small>${b ? `Twoja najlepsza podwójna, ${perc(b.pct)}` : `najlepsza podwójna, od ${MIN_ATTEMPTS} prób na jedno pole i trafienia`}</small></div></div></section>
    ${advice ? `<p>${advice}</p>` : ''}
    ${s.doubles.length ? `<section><h2>Każda podwójna osobno</h2>${s.doubles.map(d => `<div class="dbl-row"><b>${dn(d.target)}</b><span class="track"><i style="width:${d.pct}%"></i></span><span>${perc(d.pct)} (${d.hits} z ${d.attempts})</span></div>`).join('')}</section>` : ''}
    <section><h2>Forma w kolejnych meczach</h2>${trendChart(s.trend)}</section>
    <section><h2>Gdzie trafiasz</h2>${board(s.regions, s.darts)}</section>
    <section><h2>Ile punktów dają Twoje kolejki</h2>${columns(s.spread.map(x => ({ name: x.name, value: x.n, text: String(x.n), tip: `Kolejki za ${x.name} punktów: ${x.n} z ${s.visits}, czyli ${perc((x.n / s.visits) * 100)}` })), 'punkty w kolejce')}</section>
    <section><h2>Średnia w kolejnych kolejkach lega</h2>${columns(s.byVisit.map((x, i) => ({ name: i === 10 ? '11+' : String(i + 1), value: x.avg, text: num(x.avg, 0), tip: `${i === 10 ? 'Od 11. kolejki' : `${i + 1}. kolejka`}: średnio ${num(x.avg)}, liczba kolejek: ${x.n}` })), 'numer kolejki w legu')}</section>
    <section><h2>Kończenie legów</h2><div class="rows">${s.chances ? kv('Wykorzystane szanse', perc(s.chancePct), 'wygrane legi, w których rzucałeś na podwójną') : ''}${kv('Lotki na trafioną podwójną', num(s.dartsPerDouble))}${kv('Najwyższe zamknięcie', s.highCheckout ?? '–')}${s.variants.map(v => kv(`Lotki na wygrany leg ${v.name}`, num(v.avg, 0), `najlepszy: ${dartsTxt(v.best)}, wygrane: ${v.won}`)).join('')}</div></section>
    <section><h2>Punktowanie</h2><div class="rows">${kv('Najlepsza kolejka', s.bestVisit)}${s.bands.map(([k, n]) => kv(`Kolejki ${k}`, n)).join('')}</div></section>
    <section><h2>Celność</h2><div class="rows">${kv('Najczęściej trafiane pola', s.topSectors.map(x => `${x.sector}: ${perc(x.pct)}`).join(', ') || '–')}${kv('Lotki w potrójnych', perc(s.treblePct))}${kv('Pudła', perc(s.missPct))}${kv('Kolejki z furą', perc(s.bustPct))}</div></section>
    <section><h2>Bilans</h2><div class="rows">${kv('Wygrane mecze', `${s.matchesWon} z ${s.matches}`, 'dokończone, z co najmniej dwoma graczami')}${kv('Wygrane legi', `${s.legsWon} z ${s.legs}`)}${kv('Rzucone lotki', s.darts.toLocaleString('pl-PL'))}</div></section>`;
  app.innerHTML = `<div class="page"><div class="top"><h1>Statystyki</h1><button data-act="home">Nowy mecz</button></div>
    <div class="stack"><div class="chips">${players.map(p => chip('player', p.id, p.name)).join('')}</div>
    <div class="seg">${chip('start', 0, 'Wszystkie')}${chip('start', 501, '501')}${chip('start', 301, '301')}</div>
    <div class="seg">${chip('last', 0, 'Cała historia')}${chip('last', 10, 'Ostatnie 10 meczów')}</div></div>
    ${body}
    <section><h2>Dane</h2><div class="stack"><button data-act="rename">Zmień nazwę gracza</button>${players.length > 1 ? `<button data-act="delPlayer">Usuń gracza: ${esc(players.find(p => p.id === filter.player).name)}</button>` : ''}<button data-act="export">Zapisz kopię danych</button><button data-act="import">Wczytaj kopię danych</button><button class="danger" data-act="clear">Wyczyść statystyki</button></div>
    <p class="note" style="margin-top:10px">Wyniki są tylko w tym telefonie. Zapisz kopię, zanim go zmienisz lub wyczyścisz dane przeglądarki.</p></section></div>`;
}
function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'licznik-darta', version: 1, players, history: [...history, ...(current?.darts.length ? [current] : [])] })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `dart-kopia-${new Date().toLocaleDateString('sv')}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const okMatch = m => m && typeof m.id === 'string' && Number.isFinite(m.startedAt) && [301, 501].includes(m.cfg?.start) && ['legs', 'sets'].includes(m.cfg.mode)
  && m.cfg.legs >= 1 && m.cfg.sets >= 1 && Array.isArray(m.players) && m.players.length >= 1 && m.players.length <= 4
  && m.players.every(p => p && typeof p.name === 'string') && Array.isArray(m.darts) && m.darts.every(d => typeof d === 'string' && isValidDart(d));
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  let restored = 0;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'licznik-darta' || !d.history.every(okMatch) || !d.players.every(p => typeof p.id === 'string' && typeof p.name === 'string')) throw 0;
    const known = new Set([...history.map(m => m.id), current?.id]);
    const added = d.history.filter(m => !known.has(m.id));
    // mecz już znany bierzemy z kopii tylko wtedy, gdy przywraca wyczyszczonego gracza
    const ids = m => m.players.filter(p => p.id).length;
    const kept = history.map(m => { const c = d.history.find(x => x.id === m.id); if (c && ids(c) > ids(m)) { restored++; return c; } return m; });
    const merged = [...kept, ...added].sort((a, b) => a.startedAt - b.startedAt);
    if (!save('history', merged)) return;
    history = merged;
    // nazwy z kopii wygrywają, bo zwykle wczytuje się ją na nowym telefonie
    players = [...players.map(p => d.players.find(x => x.id === p.id) ?? p), ...d.players.filter(x => !players.some(p => p.id === x.id))].map(({ id, name }) => ({ id, name }));
    save('players', players); viewStats(); toast(`Wczytano mecze: ${added.length + restored}`, 'info', 2500);
  } catch { toast('To nie jest poprawna kopia danych.', 'info', 3000); }
});

// ---------- akcje ----------
const nameForm = (title, act, value = '') => { openDialog(`<form method="dialog" data-form="${act}"><h1>${title}</h1><input name="n" maxlength="20" required autocomplete="off" aria-label="Imię gracza" value="${esc(value)}"><div class="stack"><button class="primary go">Zapisz</button><button type="button" class="plain" data-act="close">Anuluj</button></div></form>`); dlg.querySelector('input').focus(); };
const saveSetup = () => { save('setup', setup); viewHome(); };
const actions = {
  close: () => dlg.close(),
  home: () => go(''), stats: () => go('statystyki'), resume: () => go('gra'),
  set: b => { setup[b.k] = b.k === 'start' ? Number(b.v) : b.v; saveSetup(); },
  theme: b => { document.documentElement.dataset.theme = b.v; save('theme', b.v); applyTheme(); const y = scrollY; viewHome(); window.scrollTo(0, y); },
  toggle: b => { setup[b.k] = !setup[b.k]; saveSetup(); },
  step: b => { setup[b.k] = Math.min(15, Math.max(1, setup[b.k] + Number(b.v))); saveSetup(); },
  seatDel: b => { setup.seats.splice(Number(b.v), 1); saveSetup(); },
  seatUp: b => { const i = Number(b.v), s = setup.seats; [s[i - 1], s[i]] = [s[i], s[i - 1]]; saveSetup(); },
  seatAdd: () => openDialog(`<h1>Dodaj gracza</h1><div class="stack">${players.filter(p => !setup.seats.includes(p.id)).map(p => `<button data-act="seatPick" data-v="${esc(p.id)}">${esc(p.name)}</button>`).join('')}<button data-act="seatPick" data-v="guest">Gość (bez statystyk)</button><button class="primary" data-act="newPlayer">Nowy gracz</button>${cancelBtn}</div>`),
  seatPick: b => { setup.seats.push(b.v); dlg.close(); saveSetup(); },
  newPlayer: () => nameForm('Nowy gracz', 'new'),
  rename: b => { renaming = b.v ?? filter.player; nameForm('Zmień nazwę gracza', 'rename', players.find(p => p.id === renaming)?.name); },
  start: () => (current?.darts.length ? openDialog(`<h1>Masz niedokończony mecz</h1><p class="note">Rozpoczęcie nowego zakończy go. Rzucone kolejki zostaną w statystykach.</p><div class="stack"><button class="primary go" data-act="startNow">Rozpocznij nowy</button>${cancelBtn}</div>`) : actions.startNow()),
  startNow: () => { if (dlg.open) dlg.close(); if (archive()) startMatch(); },
  mod: b => { mod = mod === b.v ? 'S' : b.v; drawGame(); },
  hit: b => hit(Number(b.n)),
  undo: () => { if (dlg.open) dlg.close(); current.darts.pop(); save('current', current); mod = 'S'; toastEl.className = ''; drawGame(); },
  input: b => { input = b.v; save('input', input); viewGame(); },
  matchStats: () => openDialog(`<h1>Ten mecz</h1>${summary(current)}<div class="stack"><button class="primary go" data-act="close">Wróć do gry</button></div>`),
  quit: () => openDialog(`<h1>Zakończyć mecz?</h1><div class="stack"><button class="primary go" data-act="pause">Dokończę później</button><button data-act="finish">Zakończ i zachowaj w statystykach</button><button class="danger" data-act="discard">Usuń ten mecz</button><button class="plain" data-act="close">Wróć do gry</button></div>`),
  pause: () => { dlg.close(); go(''); },
  finish: () => { if (archive()) { dlg.close(); go(''); } },
  rematch: () => { const { cfg, players: ps } = current; if (!archive()) return; dlg.close(); current = { id: uid(), startedAt: Date.now(), cfg, darts: [], players: ps }; save('current', current); viewGame(); },
  discard: () => { current = null; save('current', null); dlg.close(); go(''); },
  filter: b => { filter[b.k] = b.k === 'player' ? b.v : Number(b.v); viewStats(); },
  delPlayer: () => { const p = players.find(x => x.id === filter.player); openDialog(`<h1>Usunąć gracza ${esc(p.name)}?</h1><p class="note">Zniknie z listy razem ze swoimi statystykami. Wyniki pozostałych graczy się nie zmienią. Tego nie da się cofnąć bez kopii danych.${current?.players.some(x => x.id === p.id) ? ' Trwający mecz możesz dokończyć, ale nie trafi on do statystyk tego gracza.' : ''}</p><div class="stack"><button data-act="export">Najpierw zapisz kopię</button><button class="danger" data-act="delPlayerNow">Usuń gracza</button>${cancelBtn}</div>`); },
  delPlayerNow: () => {
    const id = filter.player, h = forget(history, id);
    if (players.length < 2 || !save('history', h)) return;
    history = h; players = players.filter(p => p.id !== id); save('players', players);
    setup.seats = setup.seats.filter(s => s !== id); if (!setup.seats.length) setup.seats = [players[0].id];
    save('setup', setup);
    if (current) { current.players = current.players.map(p => (p.id === id ? { id: null, name: nameOf(p) } : p)); save('current', current); }
    filter.player = players[0].id; dlg.close(); viewStats(); window.scrollTo(0, 0); toast('Gracz usunięty', 'info', 2000);
  },
  clear: () => { const n = esc(players.find(p => p.id === filter.player)?.name ?? ''); openDialog(`<h1>Wyczyścić statystyki?</h1><p class="note">Tego nie da się cofnąć bez kopii danych. Nazwy graczy zostaną${current?.darts.length ? ', trwający mecz też' : ''}.</p><div class="stack"><button data-act="export">Najpierw zapisz kopię</button><button class="danger" data-act="clearNow" data-v="one">Wyczyść tylko: ${n}</button><button class="danger" data-act="clearNow" data-v="all">Wyczyść wszystkich graczy</button>${cancelBtn}</div>`); },
  clearNow: b => { const h = b.v === 'all' ? [] : forget(history, filter.player); if (!save('history', h)) return; history = h; dlg.close(); viewStats(); window.scrollTo(0, 0); toast('Statystyki wyczyszczone', 'info', 2000); },
  export: exportData, import: () => $('#file').click(),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) actions[b.dataset.act](b.dataset); });
document.addEventListener('submit', e => {
  const n = new FormData(e.target).get('n').trim();
  if (!n) { e.preventDefault(); return; }
  if (e.target.dataset.form === 'new') { const id = uid(); players.push({ id, name: n }); setup.seats.push(id); save('players', players); saveSetup(); }
  else { players.find(p => p.id === renaming).name = n; save('players', players); location.hash === '#statystyki' ? viewStats() : viewHome(); }
});

// Wpisywanie na tarczy: przyłóż palec, w razie potrzeby przesuń, lotka zapisuje się po puszczeniu.
// Zsunięcie palca poza tarczę anuluje.
// Przytrzymanie przybliża tarczę wokół palca: pole pod nim zostaje to samo, a ruch staje się dokładniejszy.
let aiming = null, zoomTimer, last = null;
const ZOOM = 2, HOLD = 140;
const aimEl = $('#aim');
function aim(e) {
  const svg = $('#target'); if (!svg) return null;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()), box = $('#zoom').getBoundingClientRect();
  const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom, d = inside ? dartAt(p.x, p.y) : null;
  svg.querySelectorAll('[data-d]').forEach(x => x.classList.toggle('sel', x.dataset.d === d));
  aimEl.textContent = d ? label(d) : 'Anuluj'; aimEl.className = 'on';
  aimEl.style.left = Math.min(innerWidth - 60, Math.max(60, e.clientX)) + 'px'; aimEl.style.top = Math.max(50, e.clientY - 80) + 'px';
  return d;
}
function zoomIn(e) {
  const svg = $('#target'); if (!svg) return;
  const b = svg.getBoundingClientRect();
  svg.style.transformOrigin = `${e.clientX - b.left}px ${e.clientY - b.top}px`;
  svg.classList.add('zoomed'); svg.style.transform = `scale(${ZOOM})`;
}
function endAim() { aiming = null; clearTimeout(zoomTimer); const t = $('#target'); if (t) { t.classList.remove('zoomed'); t.style.transform = ''; } aimEl.className = ''; $('#target')?.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); }
document.addEventListener('pointerdown', e => {
  if (aiming !== null || e.button !== 0 || !e.target.closest('#target [data-d]')) return;
  aiming = e.pointerId; aim(e); clearTimeout(zoomTimer); last = e; zoomTimer = setTimeout(() => zoomIn(last), HOLD); $('#target').setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => { if (e.pointerId === aiming) { last = e; aim(e); } });
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#zoom')) e.preventDefault(); });
document.addEventListener('pointerup', e => { if (e.pointerId !== aiming) return; const d = aim(e); endAim(); if (d) throwDart(d); });
document.addEventListener('pointercancel', e => { if (e.pointerId === aiming) endAim(); });

// opis pod wykresem po dotknięciu lub najechaniu na jego element
for (const type of ['pointerover', 'click', 'focusin']) document.addEventListener(type, e => {
  const el = e.target.closest?.('[data-tip]'); if (!el) return;
  const fig = el.closest('figure');
  fig.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); el.classList.add('sel');
  fig.querySelector('.readout').textContent = el.dataset.tip;
});

// ---------- nawigacja, ekran, offline ----------
function go(h) { if (location.hash.slice(1) === h) render(); else location.hash = h; }
let lock = null;
async function keepAwake() {
  const inGame = location.hash === '#gra' && current;
  try {
    if (inGame && document.visibilityState === 'visible') { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); }
    else { await lock?.release(); lock = null; }
  } catch { /* np. tryb oszczędzania baterii */ }
}
function render() {
  if (dlg.open) dlg.close();
  toastEl.className = ''; endAim();
  const h = location.hash.slice(1);
  if (h === 'gra' && current) { viewGame(); const st = replay(current); if (st.finished) showWin(st); }
  else if (h === 'statystyki') viewStats();
  else viewHome();
  window.scrollTo(0, 0); keepAwake();
}
window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', keepAwake);
applyTheme();
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
