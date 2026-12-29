import { amend, replay, checkout, ownCheckout, ownDoubles, label, isValidDart, visitsOf } from './engine.js';
import { accuracy, compute, lastThree, forget } from './stats.js';
import { ORDER, dartAt, inputBoard } from './dartboard.js';
import { DOUBLE_MIN, averageRange, botDart, usualDouble } from './bot.js';
import { TARGETS, ROUND, drillTarget, drillDone, drillStats, okDrill } from './training.js';
import { LEVELS, MAX_LEVEL, PASS, TRIES, VISITS, canClose, closingStats, makePlan, nextLevel, okClosing, replayClosing } from './closing.js';
import { FORM, GOALS, goalNow, months, ofPlayer, okGoal, review } from './progress.js';
import { num, perc } from './format.js';
import { trendChart, columns, board } from './charts.js';
import * as cam from './camera.js';
import { CORNERS } from './vision.js';
import { allShots, clearShots, dropShot, putShot, zip } from './photos.js';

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
let training = load('training', []);
let drill = load('drill', null);
let goals = load('goals', {}); // { id gracza: { kind: 'avg' | 'dbl', value } }
let backup = load('backup', { at: 0, skip: 0 }); // at: mecze rozpoczęte później nie są w kopii, skip: przy ilu odłożono przypomnienie
let drillSetup = { kind: training.at(-1)?.kind === 'close' ? 'close' : 'dbl', player: null, mode: 'all', target: 20, pick: 'auto', level: 0, score: 32 }, shown = 30;
let setup = load('setup', { start: 501, doubleIn: false, doubleOut: true, mode: 'legs', legs: 3, sets: 2, seats: ['ja', 'ja2'] });
let filter = { player: setup.seats.find(s => players.some(p => p.id === s)) ?? players[0]?.id, start: 0, last: 0 };
let mod = 'S', renaming = null;
const HOLD_MAX = 10;
let holdSec = Math.min(HOLD_MAX, Math.max(0, Number(load('hold', 2)) || 0)); // ile sekund widać skończoną kolejkę, 0 = wcale
let input = load('input', 'keys'); // 'keys', 'board' albo 'cam'
let camUsual = input === 'cam'; // tarcza lub klawiatura włączona na chwilę wraca do kamery
let manual = load('manual', 'board'); // ostatnio używany sposób ręczny

const nameOf = pl => players.find(x => x.id === pl.id)?.name ?? pl.name;
const isBot = s => s.startsWith('bot:');
// Bot z moją średnią: średnia pierwszego gracza z profilem z 10 ostatnich meczów
const myStats = seats => {
  const id = seats.find(s => players.some(p => p.id === s));
  return compute(history.filter(m => m.players.some(p => p.id === id)).slice(-10).map(match => ({ match, p: match.players.findIndex(p => p.id === id) })));
};
const meIn = seats => seats.find(s => players.some(p => p.id === s)) ?? '';
const LEVEL_MIN = 15, LEVEL_MAX = 100;
const myLevel = seats => Math.round(Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, myStats(seats).avg ?? 30)));
// Gracz-bot ze średnią gracza z tych miejsc. Poziom nie wychodzi poza to, co da się osiągnąć przy danych podwójnych.
function autoBot(seats, dbl, doubleOut) {
  const [lo, hi] = doubleOut ? averageRange(dbl) : [0, 100], bot = Math.round(Math.min(hi, Math.max(lo, myLevel(seats))));
  return { id: null, name: `Bot ${bot}`, bot, dbl, auto: meIn(seats) };
}
// Miejsce bota w ustawieniach: bot:<poziom albo auto>:<skuteczność podwójnych w %>
function usualFor(level, seats) {
  if (level !== 'auto') return usualDouble(Number(level));
  const s = myStats(seats);
  return Math.max(DOUBLE_MIN, s.attempts >= 20 ? Math.round(s.doublePct) : usualDouble(myLevel(seats)));
}
function parseBot(seat, seats) { const [, level, dbl] = seat.split(':'); return { level, dbl: dbl ? Number(dbl) : usualFor(level, seats) }; }
const seatNames = seats => { let g = 0; const many = seats.filter(s => s === 'guest').length > 1; return seats.map(s => (isBot(s) ? (s.startsWith('bot:auto') ? 'Bot z moją średnią' : `Bot ${s.split(':')[1]}`) : s === 'guest' ? (many ? `Gość ${++g}` : 'Gość') : players.find(p => p.id === s)?.name)); };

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

const nav = on => `<nav class="tabs" aria-label="Ekrany">${[['home', 'Mecz'], ['training', 'Trening'], ['stats', 'Statystyki'], ['history', 'Historia']].map(([a, t]) => `<button data-act="${a}" ${a === on ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>`;

// ---------- nowy mecz ----------
function viewHome() {
  const s = setup, names = seatNames(s.seats);
  const seg = (key, opts, cls = '') => `<div class="seg ${cls}">${opts.map(([v, t]) => `<button data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${s[key] === v}">${t}</button>`).join('')}</div>`;
  const sw = (key, title, note) => `<div class="row"><span>${title}<small>${note}</small></span><button class="switch" role="switch" aria-label="${title}" aria-checked="${s[key]}" data-act="toggle" data-k="${key}"></button></div>`;
  const step = (key, title) => `<div class="row"><span>${title}</span><span class="stepper"><button data-act="step" data-k="${key}" data-v="-1" aria-label="Mniej" ${s[key] <= 1 ? 'disabled' : ''}>−</button><b>${s[key]}</b><button data-act="step" data-k="${key}" data-v="1" aria-label="Więcej" ${s[key] >= 15 ? 'disabled' : ''}>+</button></span></div>`;
  app.innerHTML = `<div class="page">
    ${nav('home')}${backupCard()}<h1>Nowy mecz</h1>
    <section>${seg('start', [[301, '301'], [501, '501']], 'big')}</section>
    <section><h2>Gracze</h2><div class="rows">${names.map((n, i) => `<div class="row"><span>${esc(n)}${isBot(s.seats[i]) ? `<small>podwójne ${parseBot(s.seats[i], s.seats).dbl}%</small>` : ''}${i === 0 && names.length > 1 ? '<small>zaczyna</small>' : ''}</span><span class="stepper">${isBot(s.seats[i]) ? `<button class="plain" data-act="botEdit" data-v="${i}" aria-label="Ustawienia: ${esc(n)}">✎</button>` : !players.some(p => p.id === s.seats[i]) ? '' : `<button class="plain" data-act="rename" data-v="${esc(s.seats[i])}" aria-label="Zmień nazwę: ${esc(n)}">✎</button>`}${i ? `<button class="plain" data-act="seatUp" data-v="${i}" aria-label="Przesuń wyżej: ${esc(n)}">↑</button>` : ''}${s.seats.some((x, j) => j !== i && !isBot(x)) ? `<button class="plain" data-act="seatDel" data-v="${i}" aria-label="Usuń z meczu: ${esc(n)}">×</button>` : ''}</span></div>`).join('')}
      ${names.length < 4 ? '<button class="row plain" style="border-radius:0" data-act="seatAdd">+ Dodaj gracza</button>' : ''}</div></section>
    <section><h2>Długość meczu</h2><div class="stack">${seg('mode', [['legs', 'Legi'], ['sets', 'Sety']])}
      <div class="rows">${s.mode === 'sets' ? step('sets', 'Do ilu wygranych setów') + step('legs', 'Ile legów wygrywa set') : step('legs', 'Do ilu wygranych legów')}</div></div></section>
    <section><h2>Zasady</h2><div class="rows">${sw('doubleOut', 'Kończenie na podwójnej', s.doubleOut ? 'ostatnia lotka musi trafić w podwójną lub 50' : 'leg kończy dowolna lotka, bez statystyk podwójnych')}${sw('doubleIn', 'Start od podwójnej', s.doubleIn ? 'punkty liczą się od pierwszej podwójnej' : 'punkty liczą się od pierwszej lotki')}</div></section>
    ${inputCard()}
    <section><h2>Podgląd kolejki</h2><div class="rows"><div class="row"><span>Czas po 3. lotce<small>${holdSec ? 'tyle widać wynik, zanim pokaże się następny gracz' : 'od razu pokazuje się następny gracz'}</small></span><span class="stepper"><button data-act="holdStep" data-v="-0.5" aria-label="Krócej" ${holdSec <= 0 ? 'disabled' : ''}>−</button><b class="sec">${holdSec.toLocaleString('pl-PL')} s</b><button data-act="holdStep" data-v="0.5" aria-label="Dłużej" ${holdSec >= HOLD_MAX ? 'disabled' : ''}>+</button></span></div></div></section>
    <section><h2>Wygląd</h2><div class="looks">${THEMES.map(([id, name]) => `<button data-act="theme" data-v="${id}" aria-pressed="${document.documentElement.dataset.theme === id}"><span class="mini" data-theme="${id}" aria-hidden="true"><b>501</b><i><u></u><u></u><u></u><u></u></i></span>${name}</button>`).join('')}</div></section>
    <div class="sticky">${current ? `<button class="primary go" data-act="resume">Dokończ mecz ${current.cfg.start}</button>` : ''}<button class="${current ? '' : 'primary go'}" data-act="start">${current ? 'Nowy mecz' : 'Rozpocznij mecz'}</button></div></div>`;
}

// ---------- zapis wyników i kamera ----------
let shots = null; // { n, mb } po policzeniu
function inputCard() {
  const usual = camUsual ? 'cam' : input;
  return `<section id="inputCard"><h2>Zapis wyników</h2><div class="stack"><div class="seg">${[['keys', 'Klawiatura'], ['board', 'Tarcza'], ['cam', 'Kamera']].map(([v, t]) => `<button data-act="inputSet" data-v="${v}" aria-pressed="${usual === v}">${t}</button>`).join('')}</div>
    ${usual === 'cam' ? `<div class="seg"><button aria-pressed="true">Z potwierdzeniem</button><button disabled aria-pressed="false">Bezpośrednio</button></div>
    <p class="note">Aplikacja robi zdjęcie po każdej lotce, a Ty dotykasz na nim czubka. Sama jeszcze nie rozpoznaje pól, uczy się dopiero na tych zdjęciach. Zapis bezpośredni włączymy, gdy będzie wystarczająco pewny.</p>` : ''}
    ${usual === 'cam' || shots?.n ? `<div class="rows"><div class="row"><span>Zebrane zdjęcia<small>są tylko w tym telefonie, kopia danych ich nie zawiera</small></span><b class="shots">${shots ? `${shots.n}${shots.n ? ` (${num(shots.mb)} MB)` : ''}` : '…'}</b></div></div>${shots?.n ? '<button data-act="shotsSave">Zapisz zdjęcia do pliku</button><button class="danger" data-act="shotsClear">Usuń zdjęcia</button>' : ''}` : ''}</div></section>`;
}
async function countShots() {
  try { const all = await allShots(); shots = { n: all.length, mb: all.reduce((a, s) => a + s.blob.size, 0) / 1e6 }; } catch { shots = { n: 0, mb: 0 }; }
  const el = $('#inputCard'); if (el) el.outerHTML = inputCard();
}
// Zdjęcie jest przypisane do numeru lotki w meczu, więc cofnięcie i ponowny rzut je zastępują
const shotId = () => (closing() ? `${drill.id}-${drill.darts.length}` : `${current.id}-${current.darts.length}`);
async function camDart(d, tip = null) {
  const game = closing() ? drill : current, n = game.darts.length, id = shotId();
  const photo = cam.state().waiting ? cam.take(id) : null;
  throwDart(d);
  if (game.darts.length === n) return drawCam();
  if (!closing() && replay(current).justWonLeg) cam.dropRest(); // reszta zdjęć nie ma już lotek w tym legu
  if (closing() ? !replayClosing(drill).visit.length : !replay(current).visit?.darts.length) cam.visitDone();
  drawCam();
  const p = await photo; if (!p) return;
  try { await putShot({ id, game: game.id, n, dart: d, tip, ...p }); } catch { toast('Nie udało się zapisać zdjęcia. Wynik jest zapisany.', 'info', 3500); }
}
const camOn = () => input === 'cam' && !!$('#cam');
function drawCam(why) {
  if (!camOn()) return;
  if (why === 'back') { cam.start(); return; }
  const s = cam.state(), msg = $('#camMsg'), under = $('#camKeys'), cor = CORNERS[s.picking], full = s.on && (s.picking !== null || s.marking);
  if (why === 'moved') toast('Obraz się przesunął. Sprawdź, czy linie pasują do tarczy.', 'info', 4000);
  if (why === 'bad') toast('Te punkty nie pasują do tarczy. Zaznacz je jeszcze raz po kolei.', 'info', 3500);
  $('.cam.game').classList.toggle('full', full);
  const mark = s.marking ? cam.marked() : null, st = closing() || !current ? null : replay(current), no = (closing() ? replayClosing(drill).visit : st?.visit?.darts ?? []).length;
  msg.innerHTML = s.error ? esc(s.error) : !s.on ? 'Włączam kamerę…'
    : cor ? `${s.picking ? '' : 'Ustaw telefon tak, żeby cała tarcza była w okręgu. '}<b>Punkt ${s.picking + 1} z 4:</b> drut ${cor.a} | ${cor.b}, zewnętrzny brzeg podwójnych`
    : s.picking === 4 ? '<b>Czy zielone linie leżą na drutach?</b> Punkt możesz przesunąć palcem.'
    : s.marking ? `<b>${no + 1}. lotka</b>${st ? ` · ${esc(nameOf(current.players[st.turn]))}, zostało ${st.scores[st.turn]}` : ` · zostało ${replayClosing(drill).cur?.left ?? ''}`}<br>${mark ? 'Popraw krzyżyk albo zatwierdź.' : 'Dotknij czubka nowej lotki. Dwa palce przybliżają.'}`
    : s.waiting ? 'Po kolejce kliknij „Oznacz”.' : 'Czekam na lotkę. Jeśli jej nie zauważę, dotknij obrazu.';
  const btn = (act, t, cls = '', attr = '') => `<button data-act="${act}" class="${cls}" ${attr}>${t}</button>`;
  const alt = btn('input', manual === 'keys' ? 'Klawiatura' : 'Tarcza', 'alt', `data-v="${manual}"`), miss = '<button data-act="hit" data-n="0">Pudło</button>';
  const undo = btn('undo', 'Cofnij', 'undo', (closing() ? drill.darts.length : st && humanThrew(current, st)) ? '' : 'disabled');
  under.innerHTML = s.error ? btn('camRetry', 'Spróbuj ponownie') + undo + alt
    : s.picking !== null ? (s.picking === 4 ? btn('camDone', 'Pasuje', 'primary wide') : '') + btn('camAgain', 'Od nowa', '', s.picking ? '' : 'disabled') + btn('camPoint', 'Cofnij punkt', '', s.picking ? '' : 'disabled') + (s.known ? btn('camCancel', 'Anuluj', 'alt') : alt)
    : s.marking ? btn('camOk', mark ? `Zatwierdź ${mark.dart === 'M' ? 'pudło' : label(mark.dart)}` : 'Dotknij czubka', 'primary wide', mark ? '' : 'disabled') + undo + miss + btn('camDrop', 'Odrzuć zdjęcie') + btn('camClose', 'Wróć', 'alt')
    : undo + miss + (s.waiting ? btn('camMark', `Oznacz: ${s.waiting}`, 'primary') : btn('camAgain', 'Ustaw tarczę')) + alt;
  under.classList.toggle('four', !s.error && s.picking === null);
  $('#camWhole').hidden = !s.marking;
}
cam.listen({ change: drawCam });

// ---------- gra ----------
function drawInput() {
  if (input === 'cam') {
    app.innerHTML = `<div class="game aiming cam"><div id="board"></div><div id="keys"><p id="camMsg" role="status"></p><div id="camBox"><canvas id="cam" aria-label="Obraz z kamery"></canvas><button id="camWhole" data-act="camWhole" hidden>Cała tarcza / zbliżenie</button></div><div class="under" id="camKeys"><button class="undo" data-act="undo">Cofnij</button></div></div></div>`;
    cam.start(); drawCam(); return;
  }
  cam.stop(); cam.forgetQueue(); // lotki wpisane ręcznie nie mogą trafić do czekających zdjęć
  const toCam = camUsual ? '<button class="alt" data-act="input" data-v="cam">Kamera</button>' : '', w = camUsual ? '' : 'w6';
  const nums = Array.from({ length: 20 }, (_, i) => `<button class="n" data-act="hit" data-n="${i + 1}"></button>`).join('');
  app.innerHTML = input === 'board' ? `<div class="game aiming"><div id="board"></div><div id="keys">${inputBoard()}
    <div class="under ${camUsual ? 'four' : ''}"><button class="undo" data-act="undo">Cofnij</button><button data-act="hit" data-n="0">Pudło</button><button class="alt" data-act="input" data-v="keys">Klawiatura</button>${toCam}</div></div></div>`
  : `<div class="game"><div id="board"></div><div id="keys" class="pad">
    <button class="dbl third" data-act="mod" data-v="D">Double</button><button class="trb third" data-act="mod" data-v="T">Triple</button><button class="undo" data-act="undo">Cofnij</button>
    ${nums}<button class="${w}" data-act="hit" data-n="0">Pudło</button><button data-act="hit" data-n="25">25</button><button data-act="hit" data-n="50">50</button><button class="${w} alt" data-act="input" data-v="board">Tarcza</button>${toCam}</div></div>`;
}
function viewGame() { drawInput(); mod = 'S'; drawGame(); }
// Skończona kolejka zostaje na ekranie, żeby dało się ją sprawdzić, zanim pokaże się następny gracz.
// Kolejny rzut, "Cofnij" albo dotknięcie panelu przechodzi dalej od razu.
let held = null, heldUntil = 0, heldTimer;
function release() { clearTimeout(heldTimer); held = null; heldUntil = 0; }
function hold(v, ms) {
  release(); if (!ms) return;
  held = v; heldUntil = Date.now() + ms;
  heldTimer = setTimeout(() => { release(); if (closing()) drawClosing(); else if (current && location.hash === '#gra') drawGame(); }, ms);
}
// Skuteczność podwójnych z historii gracza, liczona raz na zmianę historii
let ownCache = new Map(), ownOf = null;
function ownFor(id) {
  if (!players.some(p => p.id === id)) return null;
  if (ownOf !== history) { ownOf = history; ownCache = new Map(); }
  if (!ownCache.has(id)) ownCache.set(id, ownDoubles(ofPlayer(history, id).doubles));
  return ownCache.get(id);
}
function drawGame() {
  const m = current, st = replay(m), { cfg } = m, multi = m.players.length > 1;
  const score = i => (cfg.mode === 'sets' ? `${st.setsWon[i]} : ${st.legsWon[i]}` : st.finished && i === st.winner ? cfg.legs : st.legsWon[i]);
  const p = held ? held.p : st.finished ? st.winner : st.turn, v = held ?? st.visit ?? { darts: [] };
  const last = i => st.leg.visits.filter(x => x.p === i).at(-1);
  const mine = compute([{ match: m, p }]);
  const left = 3 - v.darts.length;
  let hint = '';
  if (held) hint = held.bust ? '<b class="got">Fura!</b>' : `Kolejka<b class="got">${held.scored}</b>`;
  else if (!st.finished) {
    if (!st.opened[p]) hint = 'Zacznij<b>od podwójnej</b>';
    else { const usual = checkout(st.scores[p], left, cfg.doubleOut), c = cfg.doubleOut ? ownCheckout(st.scores[p], left, ownFor(m.players[p].id)) : usual;
      if (c) hint = `${c.join() === usual.join() ? 'Zamknięcie' : 'Dla Ciebie'}<b>${c.map(label).join(' ')}</b>`; }
  }
  $('#board').innerHTML = `<div class="bar"><button data-act="quit">Zakończ</button><span>${cfg.start}, ${cfg.mode === 'sets' ? `set ${st.leg.set + 1}, leg ${st.leg.leg + 1}` : `leg ${st.leg.leg + 1}, do ${cfg.legs}`}</span><button data-act="matchStats">Średnie</button></div>
    ${multi ? `<div class="players">${m.players.map((pl, i) => `<${isBotPlayer(pl) ? 'div' : 'button'} class="pl ${i === p ? 'on' : ''}" ${isBotPlayer(pl) ? '' : `data-act="fixList" data-v="${i}"`} ${i === p ? 'aria-current="true"' : ''}><div><span>${i === p ? '▶ ' : ''}${esc(nameOf(pl))}</span><span class="won">${String(score(i)).replaceAll(' ', '')}</span></div><div class="line"><b>${st.scores[i]}</b><span>${last(i) ? (last(i).bust ? 'fura' : '−' + last(i).scored) : ''}</span></div><small>${last(i) ? last(i).darts.map(d => (d === 'M' ? '0' : label(d))).join(' ') + (isBotPlayer(pl) ? '' : ' ✎') : '&nbsp;'}</small></${isBotPlayer(pl) ? 'div' : 'button'}>`).join('')}</div>` : ''}
    <div class="now ${held ? 'held' : ''} ${held?.bust ? 'bust' : ''}" ${held ? 'data-act="skip"' : ''}><div class="who"><span>${held ? '' : '<i>Rzuca</i> '}${esc(nameOf(m.players[p]))}</span><span>${held ? `${multi ? `Dalej: ${esc(nameOf(m.players[st.turn]))}` : 'Dalej'} ›` : multi ? '' : `${cfg.mode === 'sets' ? 'sety : legi' : 'legi'} ${score(p)}`}</span></div>
      <div class="mid"><div class="rem">${st.scores[p]}</div><div class="hint">${hint}</div></div>
      <div class="slots">${[0, 1, 2].map(i => (!v.darts[i] ? '<button data-act="fixList" aria-label="Popraw poprzednie lotki"></button>' : isBotPlayer(m.players[p]) ? `<span class="in">${label(v.darts[i])}</span>` : `<button class="in" data-act="fix" data-v="${visitsOf(st).length - 1}" data-i="${i}" aria-label="Popraw lotkę ${label(v.darts[i])}">${label(v.darts[i])}</button>`)).join('')}<span class="sum">${v.darts.length ? '= ' + (held ? held.scored : v.before - st.scores[p]) : ''}</span></div>
      <div class="live"><span>Ostatnie 3 lotki <b>${lastThree(m, p, st) ?? '–'}</b></span><span>Średnia meczu <b>${num(mine.avg)}</b></span></div></div>`;
  const keys = $('#keys'), botTurn = !st.finished && isBotPlayer(m.players[st.turn]);
  keys.classList.toggle('wait', botTurn);
  scheduleBot();
  const undo = keys.querySelector('.undo'); if (undo) undo.disabled = !humanThrew(m, st);
  drawKeys(botTurn);
  return st;
}
function drawKeys(wait = false) {
  if (input !== 'keys') return;
  const keys = $('#keys');
  keys.className = `pad ${mod}${wait ? ' wait' : ''}`;
  keys.querySelectorAll('[data-act=mod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === mod));
  keys.querySelectorAll('.n').forEach(b => { b.textContent = (mod === 'S' ? '' : mod) + b.dataset.n; });
  keys.querySelector('[data-n="25"]').disabled = mod !== 'S';
  keys.querySelector('[data-n="50"]').disabled = mod === 'T';
}
const hit = n => (input === 'cam' && n === 0 ? camDart : throwDart)(n === 0 ? 'M' : n === 50 ? 'D25' : n === 25 ? 'S25' : mod + n);
// ---------- bot ----------
const isBotPlayer = p => Number.isFinite(p.bot);
const humanThrew = (m, st) => [...st.legs.flatMap(l => l.visits), ...(st.visit ? [st.visit] : [])].some(v => v.darts.length && !isBotPlayer(m.players[v.p]));
let botTimer;
function scheduleBot() {
  clearTimeout(botTimer);
  botTimer = setTimeout(() => {
    if (!current || location.hash !== '#gra' || dlg.open || document.hidden) return;
    const st = replay(current), pl = current.players[st.turn];
    if (!st.finished && isBotPlayer(pl)) throwDart(botDart(st, current.cfg, pl.bot, pl.dbl), true);
  }, 850 + Math.max(0, heldUntil - Date.now()));
}
dlg.addEventListener('close', () => { if (current && location.hash === '#gra') scheduleBot(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && current && location.hash === '#gra') scheduleBot(); });
// Cofnięcie usuwa rzuty bota aż do ostatniej lotki człowieka włącznie.
function undoDart() {
  while (current.darts.length) {
    current.darts.pop();
    if (!isBotPlayer(current.players[replay(current).turn])) break;
  }
}

function throwDart(d, byBot = false) {
  if (closing()) return throwClosing(d);
  if (replay(current).finished) return showWin(replay(current));
  if (!byBot && isBotPlayer(current.players[replay(current).turn])) return;
  const before = replay(current), player = before.turn;
  release(); current.darts.push(d); save('current', current); mod = 'S';
  if (!byBot) navigator.vibrate?.(12);
  const st = replay(current), v = st.leg.visits.at(-1);
  if (!st.justWonLeg && st.visit.darts.length === 0 && v?.p === player) hold(v, holdSec * 1000);
  drawGame();
  if (st.justWonLeg) showWin(st);
}
// ---------- poprawianie jednej lotki ----------
let fixing = null; // { v: numer kolejki, i: numer lotki, mod, part: część pojedynczej 'i' | 'o' | '' }
const slotBtns = (x, v) => x.darts.map((d, i) => `<button class="in" data-act="fix" data-v="${v}" data-i="${i}">${label(d)}</button>`).join('');
function fixList(only) {
  const st = replay(current), all = visitsOf(st), rows = [];
  current.players.forEach((pl, p) => {
    if (isBotPlayer(pl) || (only !== undefined && Number(only) !== p)) return;
    const now = st.visit?.darts.length && st.visit.p === p ? st.visit : null, last = st.leg.visits.filter(x => x.p === p).at(-1);
    for (const [x, t] of [[now, 'teraz'], [last, 'poprzednia kolejka']]) if (x) rows.push(`<div><h2>${esc(nameOf(pl))}<small class="note">${t}${x.bust ? ', fura' : ''}</small></h2><div class="slots three">${slotBtns(x, all.indexOf(x))}</div></div>`);
  });
  openDialog(`<h1>Popraw lotkę</h1><p class="note">${rows.length ? 'Dotknij lotki, która jest wpisana źle.' : 'W tym legu nie ma jeszcze lotek do poprawienia.'}</p><div class="stack">${rows.join('')}${cancelBtn}</div>`);
}
function fixDialog() {
  const x = visitsOf(replay(current))[fixing.v], md = fixing.mod, key = (d, t, off) => `<button data-act="fixPick" data-v="${d}" ${off ? 'disabled' : ''}>${t}</button>`;
  openDialog(`<h1>Zamiast ${label(x.darts[fixing.i])} wpisz</h1><p class="note">${esc(nameOf(current.players[x.p]))}, ${fixing.i + 1}. lotka kolejki</p><div class="stack"><div class="seg">${[['S', 'Pojedyncza'], ['D', 'Double'], ['T', 'Triple']].map(([v, t]) => `<button data-act="fixMod" data-v="${v}" aria-pressed="${md === v}">${t}</button>`).join('')}</div>${md === 'S' ? `<div class="seg" role="group" aria-label="Część pola">${[['i', 'Przy środku'], ['o', 'Przy podwójnej'], ['', 'Nie wiem']].map(([v, t]) => `<button data-act="fixPart" data-v="${v}" aria-pressed="${fixing.part === v}">${t}</button>`).join('')}</div>` : ''}
    <div class="fixpad">${Array.from({ length: 20 }, (_, i) => key(md + (i + 1) + (md === 'S' ? fixing.part : ''), (md === 'S' ? '' : md) + (i + 1))).join('')}</div><div class="fixpad rest">${key('S25', '25')}${key('D25', '50')}${key('M', 'Pudło')}</div>${cancelBtn}</div>`);
}
function applyFix(r) {
  const edited = fixing.v; fixing = null; dlg.close(); release();
  current.darts = r.darts; save('current', current); mod = 'S';
  const st = replay(current), all = visitsOf(st);
  if (!st.justWonLeg && !st.visit.darts.length && edited === all.length - 1) hold(all.at(-1), holdSec * 1000);
  drawGame();
  if (st.justWonLeg) showWin(st);
  else if (r.added) toast(`Brakujące lotki tej kolejki (${r.added}) to na razie pudła. Popraw je tak samo.`, 'info', 4500);
}
// leg: po zakończonym legu pokazuje też skuteczność w nim, o ile mecz miał już więcej legów
function summary(m, live = true, leg = null) {
  const all = m.players.map((_, p) => compute([{ match: m, p }]));
  const row = (t, f) => `<tr><td>${t}</td>${all.map(s => `<td>${f(s)}</td>`).join('')}</tr>`;
  const rate = x => (x.n ? `${perc(x.pct)}<small>${x.hits} z ${x.n}</small>` : '–');
  const inLeg = leg && m.players.map((_, p) => accuracy(leg.visits.filter(v => v.p === p))), legRow = (t, k) => `<tr><td>${t}</td>${inLeg.map(a => `<td>${rate(a[k])}</td>`).join('')}</tr>`;
  return `<table class="sums"><thead><tr><th></th>${m.players.map(p => `<th>${esc(nameOf(p))}</th>`).join('')}</tr></thead><tbody>
    ${inLeg ? `${m.cfg.doubleOut ? legRow('Podwójne, ten leg', 'doubles') : ''}${legRow('Potrójna 20, ten leg', 't20')}` : ''}${m.cfg.doubleOut ? row(inLeg ? 'Podwójne, cały mecz' : 'Podwójne', s => rate({ hits: s.doubleHits, n: s.attempts, pct: s.doublePct })) : ''}${row(inLeg ? 'Potrójna 20, cały mecz' : 'Potrójna 20', s => rate(s.t20))}
    ${live ? `<tr><td>Ostatnie 3 lotki</td>${m.players.map((_, p) => `<td>${lastThree(m, p) ?? '–'}</td>`).join('')}</tr>` : ''}${row('Pierwsze 3 kolejki', s => num(s.firstAvg))}${row('Wszystkie kolejki', s => num(s.avg))}${row('Najlepsza kolejka', s => s.bestVisit ?? '–')}</tbody></table>`;
}
// ---------- podsumowanie na tle zwykłej formy ----------
const RECORDS = { visit: ['najlepsza kolejka', v => v], avg: ['najwyższa średnia meczu', v => num(v)], checkout: ['najwyższe zamknięcie', v => v], leg: ['najkrótszy leg', v => dartsTxt(v)] };
function versus(now, usual, unit = '') {
  const d = now - usual;
  if (Math.abs(d) < 1) return 'tak jak zwykle';
  return `o ${num(Math.abs(d))}${unit} ${d > 0 ? 'lepiej' : 'gorzej'} niż zwykle`;
}
function reviewHtml(m) {
  const mine = m.players.filter(p => players.some(x => x.id === p.id));
  return mine.map(pl => {
    const r = review(m, pl.id, history), { now, usual } = r, title = mine.length > 1 ? esc(nameOf(pl)) : 'Twoja forma';
    if (!usual) return `<section class="review"><h2>${title}</h2><p class="note">Porównanie z formą pojawi się po ${plural(r.missing, 'kolejnym meczu', 'kolejnych meczach', 'kolejnych meczach')} ${m.cfg.start}.</p></section>`;
    return `<section class="review"><h2>${title}</h2><p>Średnia <b>${num(now.avg)}</b>, ${versus(now.avg, usual.avg)}</p>${now.attempts && usual.attempts ? `<p>Podwójne <b>${perc(now.doublePct)}</b>, zwykle ${perc(usual.doublePct)}</p>` : ''}
      ${r.records.map(x => `<p class="record">★ Rekord: ${RECORDS[x.kind][0]} <b>${RECORDS[x.kind][1](x.value)}</b>${x.old ? `, było ${RECORDS[x.kind][1](x.old)}` : ''}</p>`).join('')}</section>`;
  }).join('');
}
function showWin(st) {
  const leg = st.legs.filter(l => l.winner !== null).at(-1), w = leg.winner;
  const vs = leg.visits.filter(v => v.p === w), darts = vs.reduce((a, v) => a + v.darts.length, 0);
  const who = esc(nameOf(current.players[w]));
  openDialog(`<div class="winbox"><h1>${st.finished ? 'Mecz' : st.justWonSet ? 'Set' : 'Leg'} dla: ${who}</h1><p class="note">Zamknięcie ${vs.at(-1).before}, leg w ${darts} ${darts === 1 ? 'lotce' : 'lotkach'}</p>${st.finished ? reviewHtml(current) : ''}${summary(current, !st.finished, st.legs.filter(l => l.winner !== null).length > 1 ? leg : null)}</div>
    <div class="stack">${st.finished ? `<button class="primary go" data-act="finish">Zapisz mecz</button><button data-act="rematch">Zapisz i zagraj rewanż${current.players.length > 1 ? `<small class="note">zaczyna ${esc(nameOf(current.players[1]))}</small>` : ''}</button>` : '<button class="primary go" data-act="close">Następny leg</button>'}
    <button class="plain" data-act="undo">Cofnij ostatnią lotkę</button></div>`, st.finished);
  guardUntil = Date.now() + 500;
}
// Okienko po wygranym legu wyskakuje pod palcem: przez chwilę nie przyjmuje dotknięć, żeby nie cofnąć zwycięskiej lotki.
let guardUntil = 0;
function archive() {
  if (!current) return true;
  if (current.darts.length && !save('history', [...history, current])) return false;
  if (current.darts.length) history = [...history, current];
  current = null; save('current', null); return true;
}
// ---------- ustawienia bota ----------
let botForm = null; // { index: miejsce edytowanego bota albo null, level, dbl, own: czy skuteczność podwójnych ustawiono ręcznie }
// Niektórych par nie da się pogodzić: np. przy 5% na podwójnych nikt nie utrzyma średniej 80, bo leg kończy się bardzo długo.
function reachNote(f) {
  if (!setup.doubleOut) return '';
  const avg = f.level === 'auto' ? myLevel(setup.seats) : Number(f.level), [lo, hi] = averageRange(f.dbl);
  return avg > hi + 1 ? `Przy tak niskiej skuteczności średnia wyjdzie najwyżej ok. ${Math.round(hi)}.` : avg < lo - 1 ? `Przy tak wysokiej skuteczności średnia wyjdzie co najmniej ok. ${Math.round(lo)}.` : '';
}
const usualNote = f => `${f.level === 'auto' ? 'Twoje podwójne' : 'Typowo przy tej średniej'}: ${usualFor(f.level, setup.seats)}%.${setup.doubleOut ? '' : ' Teraz kończenie na podwójnej jest wyłączone, więc to ustawienie nie działa.'}`;
function botDialog() {
  const f = botForm, mine = f.level === 'auto', avg = myStats(setup.seats).avg;
  openDialog(`<h1>Ustawienia bota</h1><div class="stack botset"><div><h2>Średnia na kolejkę <output id="lvlOut">${mine ? myLevel(setup.seats) : f.level}</output></h2>
    <div class="seg">${[['fixed', 'Stała'], ['auto', 'Moja średnia']].map(([v, t]) => `<button data-act="botLevel" data-v="${v}" aria-pressed="${mine === (v === 'auto')}">${t}</button>`).join('')}</div>
    ${mine ? `<p class="note" style="margin-top:10px">${avg === null ? 'Nie masz jeszcze meczów, więc bot zagra na 30.' : 'Z Twoich 10 ostatnich meczów. Przed każdym meczem liczy się od nowa.'}</p>` : `<input type="range" id="lvl" aria-label="Średnia bota" min="${LEVEL_MIN}" max="${LEVEL_MAX}" step="1" value="${f.level}">`}</div>
    <div><label for="dbl"><h2>Skuteczność na podwójnych <output id="dblOut">${f.dbl}%</output></h2></label><input type="range" id="dbl" min="${DOUBLE_MIN}" max="100" step="1" value="${f.dbl}">
    <p class="note" id="usualNote">${usualNote(f)}</p><p class="note" id="dblNote">${reachNote(f)}</p></div>
    <button class="primary go" data-act="botSave">${f.index === null ? 'Dodaj bota' : 'Zapisz'}</button>${cancelBtn}</div>`);
}
// Dopóki suwak podwójnych nie był ruszany, podąża za średnią.
document.addEventListener('input', e => {
  const f = botForm, id = e.target.id;
  if (id === 'dbl') { f.dbl = Number(e.target.value); f.own = true; }
  else if (id === 'lvl') { f.level = e.target.value; if (!f.own) $('#dbl').value = f.dbl = usualFor(f.level, setup.seats); $('#lvlOut').textContent = f.level; $('#usualNote').textContent = usualNote(f); }
  else return;
  $('#dblOut').textContent = f.dbl + '%'; $('#dblNote').textContent = reachNote(f);
});
function startMatch() {
  const names = seatNames(setup.seats), { seats, ...cfg } = setup;
  const seat = (id, i) => { if (!isBot(id)) return { id: id === 'guest' ? null : id, name: names[i] }; const b = parseBot(id, seats), bot = Number(b.level); if (b.level === 'auto') return autoBot(seats, b.dbl, cfg.doubleOut); return { id: null, name: `Bot ${bot}`, bot, dbl: b.dbl }; };
  current = { id: uid(), startedAt: Date.now(), cfg, darts: [], players: seats.map(seat) };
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
// ---------- postępy i cel ----------
function monthsHtml(id) {
  const all = [...history, ...(current ? [current] : [])].filter(m => !filter.start || m.cfg.start === filter.start), { prev, cur, variant } = months(all, id);
  if (!prev.s.visits && !cur.s.visits) return '';
  const name = x => new Date(x.at).toLocaleDateString('pl-PL', { month: 'long' });
  const row = (t, a, b, f, better = 1, digits = 1) => {
    // różnica z liczb zaokrąglonych tak jak w tabeli, żeby się zgadzała
    const r = x => Number(x.toFixed(digits)), d = a === null || b === null ? null : r(b) - r(a), same = d !== null && Math.abs(d) < 0.05;
    const diff = d === null ? '–' : same ? 'bez zmian' : `${d > 0 ? '+' : '−'}${num(Math.abs(d), digits)}<small>${d * better > 0 ? 'lepiej' : 'gorzej'}</small>`;
    return `<tr><td>${t}</td><td>${f(a)}</td><td><b>${f(b)}</b></td><td class="${d === null || same ? '' : d * better > 0 ? 'up' : 'down'}">${diff}</td></tr>`;
  };
  return `<section><h2>Miesiąc do miesiąca</h2><table class="months"><thead><tr><th></th><th>${name(prev)}</th><th>${name(cur)}</th><th>zmiana</th></tr></thead><tbody>
    ${row('Średnia', prev.s.avg, cur.s.avg, num)}${row('Podwójne', prev.s.doublePct, cur.s.doublePct, perc, 1, Math.min(prev.s.doublePct ?? 0, cur.s.doublePct ?? 0) < 10 ? 1 : 0)}${variant ? row(`Lotki na leg ${variant}`, prev.leg, cur.leg, x => num(x, 0), -1, 0) : ''}
    <tr><td>Mecze</td><td>${prev.matches}</td><td>${cur.matches}</td><td></td></tr></tbody></table></section>`;
}
const goalText = (kind, v) => (kind === 'avg' ? num(v) : perc(v));
function goalHtml(id) {
  const g = goals[id];
  if (!g) return `<section><h2>Twój cel</h2><button style="width:100%" data-act="goal">Ustaw cel</button></section>`;
  const now = goalNow(g.kind, [...history, ...(current ? [current] : [])], id), done = now !== null && now >= g.value;
  return `<section><h2>Twój cel</h2><div class="goal"><div><span>${GOALS[g.kind].name} <b>${goalText(g.kind, g.value)}</b></span><button class="plain" data-act="goal">Zmień</button></div>
    <span class="track"><i style="width:${Math.min(100, ((now ?? 0) / g.value) * 100)}%"></i></span>
    <p class="note">${now === null ? 'Rozegraj mecz, żeby zobaczyć postęp.' : `Ostatnie ${FORM} meczów: ${goalText(g.kind, now)}. ${done ? 'Cel osiągnięty!' : `Brakuje ${num(g.value - now)}${g.kind === 'dbl' ? ' pkt proc.' : '.'}`}`}</p></div></section>`;
}
let goalForm = null;
function goalDefault(kind) {
  const { min, max } = GOALS[kind], now = goalNow(kind, history, filter.player);
  return Math.min(max, Math.max(min, now === null ? (kind === 'avg' ? 40 : 20) : Math.ceil(now) + (kind === 'avg' ? 3 : 5)));
}
function goalDialog() {
  const f = goalForm, { min, max } = GOALS[f.kind], unit = f.kind === 'dbl' ? '%' : '';
  openDialog(`<h1>Cel: ${esc(players.find(p => p.id === filter.player).name)}</h1><p class="note">Liczy się z ${FORM} ostatnich meczów.</p><div class="stack botset"><div class="seg">${Object.entries(GOALS).map(([k, g]) => `<button data-act="goalKind" data-v="${k}" aria-pressed="${f.kind === k}">${g.name}</button>`).join('')}</div>
    <div><label for="goal"><h2>${f.kind === 'avg' ? 'Średnia na kolejkę' : 'Skuteczność na podwójnych'} <output id="goalOut">${f.value}${unit}</output></h2></label><input type="range" id="goal" min="${min}" max="${max}" step="1" value="${f.value}"></div>
    <button class="primary go" data-act="goalSave">Zapisz cel</button>${goals[filter.player] ? '<button class="danger" data-act="goalDrop">Usuń cel</button>' : ''}${cancelBtn}</div>`);
}
document.addEventListener('input', e => { if (e.target.id === 'goal') { goalForm.value = Number(e.target.value); $('#goalOut').textContent = goalForm.value + (goalForm.kind === 'dbl' ? '%' : ''); } });
function setGoal(g) {
  const next = { ...goals }; if (g) next[filter.player] = g; else delete next[filter.player];
  if (!save('goals', next)) return;
  goals = next; dlg.close(); const y = scrollY; viewStats(); window.scrollTo(0, y);
}
// ---------- gdzie uciekają lotki, forma w legu, szanse ----------
const LEAKS = [['single', 'Pojedyncza tej samej liczby'], ['out', 'Pudło'], ['near', 'Sąsiednie pola'], ['other', 'Inne pola']];
const bar = (t, share, txt) => `<div class="leak"><span>${t}</span><b>${txt}</b><span class="track"><i style="width:${share}%"></i></span></div>`;
function leaksHtml(doubles) {
  const known = doubles.filter(d => d.target !== 25), total = known.reduce((a, d) => a + d.attempts, 0);
  if (total < 10) return '';
  const all = { attempts: total, hits: known.reduce((a, d) => a + d.hits, 0), miss: Object.fromEntries(LEAKS.map(([k]) => [k, known.reduce((a, d) => a + d.miss[k], 0)])) };
  const tabs = [['Wszystkie', all], ...known.filter(d => d.attempts >= 5).sort((a, b) => b.attempts - a.attempts).slice(0, 8).map(d => ['D' + d.target, d])];
  const says = x => { const { single, out, near } = x.miss, top = Math.max(single, out, near);
    if (x.attempts - x.hits < 5 || [single, out, near].filter(n => n === top).length > 1) return '';
    return top === single ? 'Najczęściej lotka ląduje za blisko środka tarczy.' : top === out ? 'Najczęściej lotka mija tarczę po zewnętrznej.' : 'Najczęściej lotka ucieka w bok.'; };
  const beside = t => { const i = ORDER.indexOf(t); return `Sąsiednie pola (${ORDER[(i + 19) % 20]} i ${ORDER[(i + 1) % 20]})`; };
  return `<section class="hits"><h2>Gdzie uciekają lotki na podwójnych</h2><div class="chips">${tabs.map(([t], i) => `<button data-act="hitsOf" data-v="${i}" aria-pressed="${!i}">${t}</button>`).join('')}</div>
    ${tabs.map(([, x], i) => `<div class="hitmap" ${i ? 'hidden' : ''}>${[['Trafiona', x.hits], ...LEAKS.map(([k, t]) => [x.target && k === 'single' ? `Pojedyncza ${x.target}` : x.target && k === 'near' ? beside(x.target) : t, x.miss[k]])].map(([t, n]) => bar(t, (n / x.attempts) * 100, `${n} z ${x.attempts} (${perc((n / x.attempts) * 100)})`)).join('')}<p class="note">${says(x)}</p></div>`).join('')}
    <p class="note">Aplikacja zakłada, że przy 32 celujesz w D16, przy 40 w D20 i tak dalej.</p></section>`;
}
const PHASES = start => ['Początek', 'Środek', 'Końcówka'].map((t, i) => [t, start ? [`${start} do ${Math.floor((start * 2) / 3) + 1}`, `${Math.floor((start * 2) / 3)} do ${Math.floor(start / 3) + 1}`, `od ${Math.floor(start / 3)} w dół`][i] : ['pierwsza', 'druga', 'ostatnia'][i] + ' jedna trzecia punktów']);
function phasesTable(m) {
  const all = m.players.map((_, p) => compute([{ match: m, p }]));
  if (!all.some(s => s.visits)) return '';
  const row = (t, note, f) => (all.every(s => f(s) === null) ? '' : `<tr><td>${t}<small class="note">${note}</small></td>${all.map(s => `<td>${num(f(s))}</td>`).join('')}</tr>`);
  return `<section><h2>Forma w trakcie meczu</h2><table class="months"><thead><tr><th>średnia</th>${m.players.map(p => `<th>${esc(nameOf(p))}</th>`).join('')}</tr></thead><tbody>${PHASES(m.cfg.start).map(([t, n], i) => row(t, n, s => s.phases[i])).join('')}${row('Pierwszy leg', 'cały', s => s.firstLeg)}${row('Ostatni leg', 'cały', s => s.lastLeg)}</tbody></table></section>`;
}

// ---------- kopia danych ----------
const BACKUP_EVERY = 30;
const unsaved = () => history.filter(m => m.startedAt > backup.at).length;
const setBackup = b => { backup = b; save('backup', b); };
function backupCard() {
  const n = unsaved();
  return n < backup.skip + BACKUP_EVERY ? '' : `<section class="remind"><h2>${plural(n, 'mecz', 'mecze', 'meczów')} bez kopii</h2><p class="note">Wyniki są tylko w tym telefonie. Kopia ochroni je, gdy go zgubisz albo wyczyścisz przeglądarkę.</p><div><button class="primary" data-act="${canSend() ? 'send' : 'export'}">${canSend() ? 'Wyślij kopię' : 'Zapisz kopię'}</button><button data-act="backupLater">Później</button></div></section>`;
}
const STAT_PARTS = [['sum', 'Podsumowanie'], ['dbl', 'Podwójne'], ['pts', 'Punktowanie'], ['prog', 'Postępy']];
let statPart = 'sum';
function viewStats() {
  if (!players.some(p => p.id === filter.player)) filter.player = players[0]?.id;
  let ms = [...history, ...(current ? [current] : [])].filter(m => m.players.some(p => p.id === filter.player) && (!filter.start || m.cfg.start === filter.start));
  if (filter.last) ms = ms.slice(-filter.last);
  const s = compute(ms.map(match => ({ match, p: match.players.findIndex(p => p.id === filter.player) })));
  const chip = (k, v, t) => `<button data-act="filter" data-k="${k}" data-v="${esc(v)}" aria-pressed="${filter[k] === v}">${esc(t)}</button>`;
  const kv = (k, v, note = '') => `<div class="row kv"><span>${k}${note ? `<small>${note}</small>` : ''}</span><b>${v}</b></div>`;
  const b = s.bestDouble, dn = t => (t === 25 ? '50' : 'D' + t), advice = tip(s);
  const parts = {
    sum: () => `<section class="hero"><div class="cream"><b>${num(s.firstAvg)}</b><small>średnia z 3 pierwszych kolejek lega</small></div><div class="cream"><b>${num(s.avg)}</b><small>średnia ze wszystkich kolejek</small></div>
      <div class="best"><div><b>${perc(s.doublePct)}</b><small>skuteczność na podwójnych${s.attempts ? `, ${s.doubleHits} z ${plural(s.attempts, 'próby', 'prób', 'prób')}` : ''}</small></div>
      <div><b>${b ? dn(b.target) : '–'}</b><small>${b ? `najczęściej trafiana podwójna: ${plural(b.hits, 'raz', 'razy', 'razy')}, skuteczność ${perc(b.pct)}` : 'najczęściej trafiana podwójna'}</small></div></div></section>
    ${advice ? `<p>${advice}</p>` : ''}
    <section><h2>Bilans</h2><div class="rows">${kv('Wygrane mecze', `${s.matchesWon} z ${s.matches}`, 'dokończone, z co najmniej dwoma graczami')}${kv('Wygrane legi', `${s.legsWon} z ${s.legs}`)}${kv('Rzucone lotki', s.darts.toLocaleString('pl-PL'))}</div></section>`,
    dbl: () => `${s.doubles.length ? `<section><h2>Każda podwójna osobno</h2><p class="note" style="margin:-6px 0 8px">Od najczęściej trafianej. Pasek pokazuje liczbę trafień.</p>${s.doubles.map(d => `<div class="dbl-row"><b>${dn(d.target)}</b><span class="track"><i style="width:${b ? (d.hits / b.hits) * 100 : 0}%"></i></span><span>${d.hits} z ${d.attempts} (${perc(d.pct)})</span></div>`).join('')}</section>` : ''}
    ${leaksHtml(s.doubles)}
    ${s.finishes.some(f => f.n) ? `<section><h2>Szanse na zamknięcie</h2><p class="note" style="margin:-6px 0 8px">Kolejki, które dało się skończyć trzema lotkami, i ile z nich zamknęło lega.</p>${s.finishes.filter(f => f.n).map(f => bar(`Zostało ${f.lo}–${f.hi}`, f.pct, `${f.won} z ${f.n} (${perc(f.pct)})`)).join('')}</section>` : ''}
    <section><h2>Kończenie legów</h2><div class="rows">${s.chances ? kv('Wykorzystane szanse', perc(s.chancePct), 'wygrane legi, w których rzucałeś na podwójną') : ''}${kv('Lotki na trafioną podwójną', num(s.dartsPerDouble))}${kv('Najwyższe zamknięcie', s.highCheckout ?? '–')}${s.variants.map(v => kv(`Lotki na wygrany leg ${v.name}`, num(v.avg, 0), `najlepszy: ${dartsTxt(v.best)}, wygrane: ${v.won}`)).join('')}</div></section>`,
    pts: () => `<section><h2>Gdzie trafiasz</h2>${board(s.regions, s.darts)}</section>
    <section><h2>Ile punktów dają Twoje kolejki</h2>${columns(s.spread.map(x => ({ name: x.name, value: x.n, text: String(x.n), tip: `Kolejki za ${x.name} punktów: ${x.n} z ${s.visits}, czyli ${perc((x.n / s.visits) * 100)}` })), 'punkty w kolejce')}</section>
    <section><h2>Średnia w kolejnych kolejkach lega</h2>${columns(s.byVisit.map((x, i) => ({ name: i === 10 ? '11+' : String(i + 1), value: x.avg, text: num(x.avg, 0), tip: `${i === 10 ? 'Od 11. kolejki' : `${i + 1}. kolejka`}: średnio ${num(x.avg)}, liczba kolejek: ${x.n}` })), 'numer kolejki w legu')}</section>
    <section><h2>Punktowanie</h2><div class="rows">${kv('Najlepsza kolejka', s.bestVisit)}${s.bands.map(([k, n]) => kv(`Kolejki ${k}`, n)).join('')}</div></section>
    <section><h2>Celność</h2><div class="rows">${kv('Najczęściej trafiane pola', s.topSectors.map(x => `${x.sector}: ${perc(x.pct)}`).join(', ') || '–')}${kv('Lotki w potrójnych', perc(s.treblePct))}${kv('Pudła', perc(s.missPct))}${kv('Kolejki z furą', perc(s.bustPct))}</div></section>`,
    prog: () => `${goalHtml(filter.player)}${monthsHtml(filter.player)}
    <section><h2>Forma w kolejnych meczach</h2>${trendChart(s.trend)}</section>
    <section><h2>Forma w trakcie meczu</h2><div class="rows">${PHASES().map(([t, n], i) => kv(t + ' lega', num(s.phases[i]), n)).join('')}${s.firstLeg === null ? '' : kv('Pierwszy leg meczu', num(s.firstLeg), 'mecze z co najmniej 2 legami') + kv('Ostatni leg meczu', num(s.lastLeg))}</div></section>`,
  };
  const body = !s.visits ? '<p class="note">Brak danych dla tego wyboru. Rozegraj mecz, a statystyki pojawią się tutaj.</p>'
    : `<div class="seg parts">${STAT_PARTS.map(([k, t]) => `<button data-act="statPart" data-v="${k}" aria-pressed="${statPart === k}">${t}</button>`).join('')}</div>${parts[statPart]()}`;
  app.innerHTML = `<div class="page">${nav('stats')}<h1>Statystyki</h1>
    <div class="stack"><div class="chips">${players.map(p => chip('player', p.id, p.name)).join('')}</div>
    <div class="seg">${chip('start', 0, 'Wszystkie')}${chip('start', 501, '501')}${chip('start', 301, '301')}</div>
    <div class="seg">${chip('last', 0, 'Cała historia')}${chip('last', 10, 'Ostatnie 10 meczów')}</div></div>
    ${body}
    ${s.visits && statPart !== 'sum' ? '' : `<section><h2>Dane</h2><div class="stack"><button data-act="rename">Zmień nazwę gracza</button>${players.length > 1 ? `<button data-act="delPlayer">Usuń gracza: ${esc(players.find(p => p.id === filter.player).name)}</button>` : ''}${canSend() ? '<button data-act="send">Wyślij kopię (Dysk, e-mail)</button>' : ''}<button data-act="export">Zapisz kopię danych</button><button data-act="import">Wczytaj kopię danych</button><button class="danger" data-act="clear">Wyczyść statystyki</button></div>
    <p class="note" style="margin-top:10px">Wyniki są tylko w tym telefonie. ${backup.at ? `Ostatnia kopia: ${when(backup.made)}. Mecze od tego czasu: ${unsaved()}.` : 'Nie masz jeszcze kopii.'}</p></section>`}</div>`;
}
// ---------- historia meczów ----------
const when = t => new Date(t).toLocaleString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const result = (m, st, i) => (m.cfg.mode === 'sets' ? st.setsWon[i] : st.legs.filter(l => l.winner === i).length);
function viewHistory() {
  const list = [...history].reverse();
  app.innerHTML = `<div class="page">${nav('history')}<h1>Historia meczów</h1>${!list.length ? '<p class="note">Zakończone mecze pojawią się tutaj.</p>' : `<div class="stack">${list.slice(0, shown).map(m => {
    const st = replay(m);
    return `<button class="match" data-act="openMatch" data-v="${esc(m.id)}"><span class="note">${when(m.startedAt)}, ${m.cfg.start}${st.finished ? '' : ', niedokończony'}</span>${m.players.map((p, i) => `<span class="mrow ${st.winner === i ? 'win' : ''}"><span>${esc(nameOf(p))}</span><small>śr. ${num(compute([{ match: m, p: i }]).avg)}</small><b>${result(m, st, i)}</b></span>`).join('')}</button>`;
  }).join('')}${list.length > shown ? '<button data-act="more">Pokaż starsze</button>' : ''}</div>`}</div>`;
}
// Tarcza z trafieniami w jednym meczu, przełączana między graczami
function matchBoards(m) {
  const all = m.players.map((_, p) => compute([{ match: m, p }]));
  const first = Math.max(0, m.players.findIndex((p, i) => p.id && all[i].darts));
  return `<section class="hits"><h2>Trafione pola</h2>${m.players.length > 1 ? `<div class="chips">${m.players.map((p, i) => `<button data-act="hitsOf" data-v="${i}" aria-pressed="${i === first}">${esc(nameOf(p))}</button>`).join('')}</div>` : ''}
    ${all.map((s, i) => `<div class="hitmap" ${i === first ? '' : 'hidden'}>${s.darts ? board(s.regions, s.darts) : '<p class="note">Brak skończonych kolejek w tym meczu.</p>'}</div>`).join('')}</section>`;
}
function viewMatch(id) {
  const m = history.find(x => x.id === id);
  if (!m) return go('historia');
  const st = replay(m), c = m.cfg, legs = st.legs.filter(l => l.visits.length);
  const cell = v => (v ? `<td title="${v.darts.map(label).join(', ')}">${v.bust ? 'fura' : v.scored}<small>${v.darts.map(d => (d === 'M' ? '0' : label(d))).join(' ')}</small></td><td>${v.after}</td>` : '<td></td><td></td>');
  app.innerHTML = `<div class="page">${nav('history')}<div><h1>${st.finished ? `Wygrywa ${esc(nameOf(m.players[st.winner]))}` : 'Mecz niedokończony'}</h1>
    <p class="note">${when(m.startedAt)}, ${c.start}, ${c.mode === 'sets' ? `wygrane sety: ${c.sets}, wygrane legi w secie: ${c.legs}` : `do ${c.legs === 1 ? '1 wygranego lega' : `${c.legs} wygranych legów`}`}, ${c.doubleOut ? 'koniec na podwójnej' : 'koniec dowolny'}${c.doubleIn ? ', start od podwójnej' : ''}</p>${summary(m, false)}</div>
    ${phasesTable(m)}${matchBoards(m)}
    <section><h2>Legi</h2><div class="stack">${legs.map((l, i) => {
      const by = m.players.map((_, p) => l.visits.filter(v => v.p === p)), n = Math.max(...by.map(x => x.length));
      return `<details><summary><span>${c.mode === 'sets' ? `Set ${l.set + 1}, leg ${l.leg + 1}` : `Leg ${i + 1}`}</span><span class="note">${l.winner === null ? 'przerwany' : `${esc(nameOf(m.players[l.winner]))}, ${dartsTxt(by[l.winner].reduce((a, v) => a + v.darts.length, 0))}`}</span></summary>
        <div class="scroll"><table class="visits"><thead><tr><th></th>${m.players.map(p => `<th colspan="2">${esc(nameOf(p))}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: n }, (_, r) => `<tr><td>${r + 1}</td>${by.map(x => cell(x[r])).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    }).join('')}</div><p class="note" style="margin-top:10px">W tabeli: punkty z kolejki, pod nimi lotki, a obok, ile zostało.</p></section>
    <div class="stack"><button data-act="history">Wszystkie mecze</button><button class="danger" data-act="delMatch" data-v="${esc(m.id)}">Usuń ten mecz</button></div></div>`;
}

// ---------- trening podwójnych ----------
const dName = t => (t === 25 ? '50' : 'D' + t);
// Wpisy treningu danego gracza i rodzaju: podwójne albo zamknięcia
const ofDrill = (t, { player, kind }) => t.player === player && (t.kind === 'close') === (kind === 'close');
function viewTraining() {
  const ds = drillSetup;
  if (!players.some(p => p.id === ds.player)) ds.player = filter.player;
  const s = drillStats(training, ds.player), rounds = s.rounds.slice(-8);
  const top = `<div class="page">${nav('training')}<div><h1>Trening</h1><p class="note">Wyniki treningu są osobno i nie zmieniają statystyk z meczów.</p></div>
    <div class="stack"><div class="seg">${[['dbl', 'Podwójne'], ['close', 'Zamknięcia']].map(([v, t]) => `<button data-act="drillSet" data-k="kind" data-v="${v}" aria-pressed="${ds.kind === v}">${t}</button>`).join('')}</div>
      <div class="chips">${players.map(p => `<button data-act="drillSet" data-k="player" data-v="${esc(p.id)}" aria-pressed="${ds.player === p.id}">${esc(p.name)}</button>`).join('')}</div>
`;
  const wipe = training.some(t => ofDrill(t, ds)) ? `<button class="danger" data-act="drillClear">Wyzeruj wyniki: ${ds.kind === 'close' ? 'zamknięcia' : 'podwójne'}</button>` : '';
  const start = `${wipe}<div class="sticky">${drill ? `<button class="primary go" data-act="drillResume">Dokończ: ${drill.kind === 'close' ? 'zamknięcia' : 'podwójne'}</button>` : ''}<button class="${drill ? '' : 'primary go'}" data-act="drillStart">${drill ? 'Nowy trening' : 'Rozpocznij trening'}</button></div></div>`;
  if (ds.kind === 'close') { app.innerHTML = top + closingSetup() + start; return; }
  app.innerHTML = `${top}      <div class="seg">${[['all', 'Wszystkie po kolei'], ['one', 'Jedno pole']].map(([v, t]) => `<button data-act="drillSet" data-k="mode" data-v="${v}" aria-pressed="${ds.mode === v}">${t}</button>`).join('')}</div>
      ${ds.mode === 'all' ? '<p class="note">Po 3 lotki na każdą podwójną od D1 do D20 i na środek. Razem 63 lotki.</p>' : `<div class="targets">${TARGETS.map(t => `<button data-act="drillSet" data-k="target" data-v="${t}" aria-pressed="${ds.target === t}">${dName(t)}</button>`).join('')}</div>${s.weakest ? `<p class="note">Najsłabiej idzie Ci ${dName(s.weakest.target)}: ${perc(s.weakest.pct)}.</p>` : ''}`}</div>
    ${s.attempts ? `<section class="hero"><div class="cream"><b>${perc(s.pct)}</b><small>trafionych podwójnych, ${s.hits} z ${s.attempts}</small></div><div class="cream"><b>${s.best ?? '–'}</b><small>najlepsza pełna runda, trafienia na ${ROUND} lotki</small></div></section>
    ${rounds.length > 1 ? `<section><h2>Trafienia w kolejnych rundach</h2>${columns(rounds.map(r => { const d = new Date(r.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' }); return { name: d, value: r.hits, text: String(r.hits), tip: `${d}: ${r.hits} trafień, ${perc((r.hits / ROUND) * 100)}` }; }), 'data rundy')}</section>` : ''}
    <section><h2>Każda podwójna osobno</h2>${s.targets.map(d => `<div class="dbl-row"><b>${dName(d.target)}</b><span class="track"><i style="width:${d.pct}%"></i></span><span>${perc(d.pct)} (${d.hits} z ${d.attempts})</span></div>`).join('')}</section>` : ''}
    ${start}`;
}
// ---------- trening zamknięć ----------
const closing = () => location.hash === '#rzuty' && drill?.kind === 'close';
const closeTxt = n => plural(n, 'zamknięcie', 'zamknięcia', 'zamknięć');
function newClosing() {
  const ds = drillSetup, level = ds.level || closingStats(training, ds.player).level, one = ds.pick === 'one';
  return { id: uid(), player: ds.player, at: Date.now(), kind: 'close', mode: ds.pick, level, plan: one ? Array(TRIES).fill(ds.score) : makePlan(level, ofPlayer(history, ds.player).doubles), darts: [] };
}
function closingSetup() {
  const ds = drillSetup, s = closingStats(training, ds.player), level = ds.level || s.level, rounds = s.rounds.slice(-8), own = ownFor(ds.player);
  const bad = !canClose(ds.score);
  return `<div class="seg">${[['auto', 'Dobrane dla mnie'], ['one', 'Jeden wynik']].map(([v, t]) => `<button data-act="drillSet" data-k="pick" data-v="${v}" aria-pressed="${ds.pick === v}">${t}</button>`).join('')}</div>
      ${ds.pick === 'auto' ? `<div class="seg" role="group" aria-label="Poziom">${[1, 2, 3, 4].map(n => `<button data-act="drillSet" data-k="level" data-v="${n}" aria-pressed="${level === n}">${n}</button>`).join('')}</div>
      <p class="note"><b>Poziom ${level}: ${LEVELS[level]}.</b> ${level > 2 ? '' : own ? 'Dobrane z Twoich meczów. ' : 'W Twoich meczach jest jeszcze za mało rzutów na podwójne, więc zaczynamy od wygodnych wyników. '}W rundzie jest ${TRIES} prób: 7 z tego poziomu, 2 na słabszych podwójnych i 1 trudniejsza. Od ${PASS} zamknięć ${level < MAX_LEVEL ? 'przechodzisz wyżej' : 'masz zaliczony najwyższy poziom'}.</p>`
    : `<div class="targets">${[16, 24, 32, 36, 40, 50, 56].map(n => `<button data-act="drillSet" data-k="score" data-v="${n}" aria-pressed="${ds.score === n}">${n}</button>`).join('')}</div>
      <label class="row"><span>Inny wynik, od 2 do 170</span><input id="closeScore" type="number" inputmode="numeric" min="2" max="170" value="${ds.score}"></label>${bad ? '<p class="note">Tego wyniku nie da się zamknąć jedną kolejką. Wybierz inny.</p>' : ''}`}
      <p class="note">Na każdą próbę masz ${VISITS} kolejki, czyli najwyżej ${VISITS * 3} lotek.</p></div>
    ${s.tries ? `<section class="hero"><div class="cream"><b>${perc(s.closedPct)}</b><small>zamkniętych prób, ${s.closed} z ${s.tries}</small></div><div class="cream"><b>${perc(s.pct)}</b><small>trafionych podwójnych, ${s.hits} z ${s.attempts}</small></div></section>` : ''}
    ${rounds.length > 1 ? `<section><h2>Zamknięcia w kolejnych rundach</h2>${columns(rounds.map(r => ({ name: 'poz. ' + r.level, value: r.closed, text: String(r.closed), tip: `${new Date(r.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}, poziom ${r.level}: ${closeTxt(r.closed)} na ${TRIES} prób` })), 'poziom rundy')}</section>` : ''}
    ${s.scores.length ? `<section><h2>Najczęściej ćwiczone wyniki</h2>${s.scores.slice(0, 12).map(x => `<div class="dbl-row"><b>${x.score}</b><span class="track"><i style="width:${(x.closed / x.tries) * 100}%"></i></span><span>${x.closed} z ${x.tries} (${perc((x.closed / x.tries) * 100)})</span></div>`).join('')}</section>` : ''}`;
}
function viewClosing() { drawInput(); mod = 'S'; drawClosing(); if (replayClosing(drill).done) closingDone(); }
// held: { t: próba, v: kolejka, end: czy próba się skończyła }
function drawClosing() {
  const r = replayClosing(drill), h = held, t = h ? h.t : r.cur ?? r.tries.at(-1), darts = h ? h.v.darts : r.cur ? r.visit : t.visits.at(-1).darts;
  const no = h ? r.tries.indexOf(t) + 1 || r.tries.length + 1 : Math.min(TRIES, r.tries.length + 1), visitNo = h ? t.visits.indexOf(h.v) + 1 : Math.min(VISITS, t.visits.length + 1);
  const left = h ? h.v.after : t.left;
  let hint = '';
  if (h) hint = h.end ? (t.closed ? `Zamknięte<b class="got">${t.score}</b>` : `Nie tym razem<b>${t.back ? 'wróci później' : 'dalej następny'}</b>`) : h.v.bust ? '<b class="got">Fura!</b>' : `Zostało<b class="got">${left}</b>`;
  else if (r.cur) {
    const own = ownFor(drill.player), way = ownCheckout(left, 3 - darts.length, own), set = way ? null : ownCheckout(left, 3, own);
    hint = way ? `Zamknięcie<b>${way.map(label).join(' ')}</b>` : set ? `Na ustawienie<b>${label(set[0])}</b>` : '';
  }
  $('#board').innerHTML = `<div class="bar"><button data-act="drillQuit">Zakończ</button><span>próba ${no} z ${TRIES}</span><span class="tail">${drill.mode === 'auto' ? 'poziom ' + drill.level : 'jeden wynik'}</span></div>
    <div class="dots" role="img" aria-label="Zamknięte ${r.closed} z ${r.tries.length}">${Array.from({ length: TRIES }, (_, i) => { const x = r.tries[i]; return `<i class="${x ? (x.closed ? 'yes' : 'no') : i === no - 1 ? 'cur' : ''}">${x ? (x.closed ? '✓' : '×') : ''}</i>`; }).join('')}</div>
    <div class="now ${h ? 'held' : ''} ${h && (h.v.bust || (h.end && !t.closed)) ? 'bust' : ''}" ${h ? 'data-act="skip"' : ''}><div class="who"><span>Zamknij ${t.score}</span><span>${h ? 'Dalej ›' : `kolejka ${visitNo} z ${VISITS}`}</span></div>
      <div class="mid"><div class="rem">${left}</div><div class="hint">${hint}</div></div>
      <div class="slots three">${[0, 1, 2].map(i => `<span class="${darts[i] ? 'in' : ''}">${darts[i] ? label(darts[i]) : ''}</span>`).join('')}</div>
      <div class="live"><span>Zamknięte <b>${r.closed} z ${r.tries.length}</b></span><span>${esc(players.find(p => p.id === drill.player)?.name ?? '')}</span></div></div>`;
  const undo = $('#keys .undo'); if (undo) undo.disabled = !drill.darts.length;
  drawKeys();
}
function throwClosing(d) {
  if (replayClosing(drill).done) return closingDone();
  release(); drill.darts.push(d); save('drill', drill); mod = 'S'; navigator.vibrate?.(12);
  const r = replayClosing(drill);
  if (!r.visit.length) {
    const end = !r.cur || !r.cur.visits.length, t = end ? r.tries.at(-1) : r.cur;
    // koniec próby zawsze widać choć chwilę, bo potem od razu zmienia się wynik do zamknięcia
    if (!r.done) hold({ t, v: t.visits.at(-1), end }, Math.max(end ? 1500 : 0, holdSec * 1000));
  }
  drawClosing();
  if (r.done) closingDone();
}
function closingDone() {
  const r = replayClosing(drill), one = drill.mode === 'one', next = nextLevel(drill.level, r.closed), at = r.tries.flatMap(t => t.attempts), hits = at.filter(a => a.hit).length;
  const says = one ? '' : r.closed < PASS ? `Do następnego poziomu trzeba ${PASS} zamknięć, zabrakło ${PASS - r.closed}.` : next > drill.level ? `Przechodzisz na poziom ${next}: ${LEVELS[next].toLowerCase()}.` : 'Najwyższy poziom zaliczony.';
  openDialog(`<h1>${!one && next > drill.level ? 'Poziom zaliczony!' : 'Runda ukończona'}</h1><p>Zamknięte <b>${r.closed} z ${TRIES}</b>. ${says}</p><p class="note">${at.length ? `Podwójne: ${hits} z ${at.length}, czyli ${perc((hits / at.length) * 100)}.` : 'Bez rzutów na podwójną.'}</p>
    <div class="tries">${r.tries.map(t => `<span class="${t.closed ? 'yes' : ''}">${t.score} ${t.closed ? '✓' : '×'}</span>`).join('')}</div>
    <div class="stack"><button class="primary go" data-act="closeAgain">Zapisz i graj następną</button><button data-act="closeSave">Zapisz i zakończ</button><button class="plain" data-act="undo">Cofnij ostatnią lotkę</button></div>`, true);
  guardUntil = Date.now() + 500;
}
function keepClosing() {
  if (drill.darts.length && !save('training', [...training, drill])) return false;
  if (drill.darts.length) training = [...training, drill];
  drill = null; save('drill', null); if (dlg.open) dlg.close(); return true;
}
function endClosing() { if (keepClosing()) go('trening'); }
// ---------- trening podwójnych, rzuty ----------
function viewDrill() {
  const d = drill, n = d.hits.length, done = drillDone(d), i = done ? n - 1 : n, from = i - (i % 3), hits = [...d.hits].filter(x => x === '1').length;
  app.innerHTML = `<div class="game drill"><div class="bar"><button data-act="drillQuit">Zakończ</button><span>${d.mode === 'all' ? `pole ${Math.floor(i / 3) + 1} z ${TARGETS.length}` : dartsTxt(n)}</span><span style="width:80px"></span></div>
    <div class="now"><div class="who"><span>${esc(players.find(p => p.id === d.player)?.name ?? '')}</span><span>trafione ${hits} z ${n}</span></div>
      <div class="aimfor">${dName(drillTarget(d, i))}</div>
      <div class="slots three">${[0, 1, 2].map(k => { const h = d.hits[from + k]; return `<span class="${h ? 'in' : ''}">${h === '1' ? 'Trafiona' : h ? 'Pudło' : ''}</span>`; }).join('')}</div></div>
    <button class="big dbl" data-act="drillHit" data-v="1">Trafiona</button><button class="big" data-act="drillHit" data-v="0">Pudło</button><button class="undo2" data-act="drillUndo" ${n ? '' : 'disabled'}>Cofnij</button></div>`;
}
function endDrill() {
  const d = drill;
  if (d.hits.length && !save('training', [...training, d])) return;
  const before = drillStats(training, d.player);
  if (d.hits.length) training = [...training, d];
  drill = null; save('drill', null); go('trening');
  if (!d.hits.length) return;
  const hits = [...d.hits].filter(x => x === '1').length, full = drillDone(d), record = full && before.best !== null && hits > before.best;
  // okienko po przejściu na ekran treningu, bo zmiana ekranu zamyka otwarte
  setTimeout(() => openDialog(`<h1>${record ? 'Nowy rekord!' : full ? 'Runda ukończona' : 'Trening zapisany'}</h1><p class="note">Trafione podwójne: ${hits} z ${d.hits.length}, czyli ${perc((hits / d.hits.length) * 100)}.${full && before.best !== null ? ` Poprzednia najlepsza runda: ${before.best}.` : ''}</p><div class="stack"><button class="primary go" data-act="close">Dobrze</button></div>`), 60);
}

const copyText = () => JSON.stringify({ app: 'licznik-darta', version: 1, players, training, goals, history: [...history, ...(current?.darts.length ? [current] : [])] });
const copyName = ext => `dart-kopia-${new Date().toLocaleDateString('sv')}.${ext}`;
// Trwający mecz jest w kopii tylko częściowo, więc dalej liczy się jako niezapisany.
function backupDone() {
  setBackup({ at: current ? current.startedAt - 1 : Date.now(), made: Date.now(), skip: 0 });
  if (dlg.open) return;
  const y = scrollY; if (location.hash === '#statystyki') viewStats(); else if (!location.hash.slice(1)) viewHome(); else return;
  window.scrollTo(0, y);
}
// Okno udostępniania w Chrome nie przyjmuje plików .json, dlatego wysyłana kopia ma końcówkę .txt
const canSend = () => { try { return !!navigator.canShare?.({ files: [new File(['{}'], 'k.txt', { type: 'text/plain' })] }); } catch { return false; } };
async function sendCopy() {
  try { await navigator.share({ files: [new File([copyText()], copyName('txt'), { type: 'text/plain' })] }); backupDone(); toast('Kopia przekazana', 'info', 2000); }
  catch (e) { if (e.name !== 'AbortError') exportData(); }
}
function exportData() {
  const blob = new Blob([copyText()], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = copyName('json'); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  backupDone();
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
    if (d.app !== 'licznik-darta' || !d.history.every(okMatch) || !d.players.every(p => typeof p.id === 'string' && typeof p.name === 'string') || !(d.training ?? []).every(x => (x?.kind === 'close' ? okClosing(x) : okDrill(x)))) throw 0;
    const known = new Set([...history.map(m => m.id), current?.id]);
    const added = d.history.filter(m => !known.has(m.id));
    // mecz już znany bierzemy z kopii tylko wtedy, gdy przywraca wyczyszczonego gracza
    const ids = m => m.players.filter(p => p.id).length;
    const kept = history.map(m => { const c = d.history.find(x => x.id === m.id); if (c && ids(c) > ids(m)) { restored++; return c; } return m; });
    const merged = [...kept, ...added].sort((a, b) => a.startedAt - b.startedAt);
    const drills = [...training, ...(d.training ?? []).filter(x => !training.some(t => t.id === x.id))].sort((a, b) => a.at - b.at);
    if (!save('history', merged) || !save('training', drills)) return;
    training = drills;
    const fromCopy = Object.fromEntries(Object.entries(d.goals ?? {}).filter(([, g]) => okGoal(g)));
    goals = { ...fromCopy, ...goals }; save('goals', goals);
    history = merged;
    // nazwy z kopii wygrywają, bo zwykle wczytuje się ją na nowym telefonie
    players = [...players.map(p => d.players.find(x => x.id === p.id) ?? p), ...d.players.filter(x => !players.some(p => p.id === x.id))].map(({ id, name }) => ({ id, name }));
    if (history.every(m => d.history.some(x => x.id === m.id))) setBackup({ at: current ? current.startedAt - 1 : Date.now(), made: f.lastModified || Date.now(), skip: 0 });
    save('players', players); viewStats(); toast(`Wczytano mecze: ${added.length + restored}`, 'info', 2500);
  } catch { toast('To nie jest poprawna kopia danych.', 'info', 3000); }
});

// ---------- akcje ----------
const nameForm = (title, act, value = '') => { openDialog(`<form method="dialog" data-form="${act}"><h1>${title}</h1><input name="n" maxlength="20" required autocomplete="off" aria-label="Imię gracza" value="${esc(value)}"><div class="stack"><button class="primary go">Zapisz</button><button type="button" class="plain" data-act="close">Anuluj</button></div></form>`); dlg.querySelector('input').focus(); };
const saveSetup = () => { save('setup', setup); viewHome(); };
const actions = {
  close: () => dlg.close(),
  home: () => go(''), training: () => go('trening'), history: () => { shown = 30; go('historia'); }, stats: () => go('statystyki'), resume: () => go('gra'),
  set: b => { setup[b.k] = b.k === 'start' ? Number(b.v) : b.v; saveSetup(); },
  theme: b => { document.documentElement.dataset.theme = b.v; save('theme', b.v); applyTheme(); const y = scrollY; viewHome(); window.scrollTo(0, y); },
  toggle: b => { setup[b.k] = !setup[b.k]; saveSetup(); },
  step: b => { setup[b.k] = Math.min(15, Math.max(1, setup[b.k] + Number(b.v))); saveSetup(); },
  holdStep: b => { holdSec = Math.min(HOLD_MAX, Math.max(0, holdSec + Number(b.v))); save('hold', holdSec); const y = scrollY; viewHome(); window.scrollTo(0, y); },
  seatDel: b => { setup.seats.splice(Number(b.v), 1); saveSetup(); },
  seatUp: b => { const i = Number(b.v), s = setup.seats; [s[i - 1], s[i]] = [s[i], s[i - 1]]; saveSetup(); },
  seatAdd: () => openDialog(`<h1>Dodaj gracza</h1><div class="stack">${players.filter(p => !setup.seats.includes(p.id)).map(p => `<button data-act="seatPick" data-v="${esc(p.id)}">${esc(p.name)}</button>`).join('')}<button data-act="seatPick" data-v="guest">Gość (bez statystyk)</button><button data-act="botPick">Bot (przeciwnik komputerowy)</button><button class="primary" data-act="newPlayer">Nowy gracz</button>${cancelBtn}</div>`),
  seatPick: b => { setup.seats.push(b.v); dlg.close(); saveSetup(); },
  botPick: () => { botForm = { index: null, level: 'auto', dbl: usualFor('auto', setup.seats) }; botDialog(); },
  botEdit: b => { const x = parseBot(setup.seats[Number(b.v)], setup.seats); botForm = { index: Number(b.v), ...x, own: x.dbl !== usualFor(x.level, setup.seats) }; botDialog(); },
  botLevel: b => { const f = botForm; if ((f.level === 'auto') === (b.v === 'auto')) return; f.level = b.v === 'auto' ? 'auto' : String(myLevel(setup.seats)); if (!f.own) f.dbl = usualFor(f.level, setup.seats); botDialog(); },
  botSave: () => { const f = botForm, seat = `bot:${f.level}:${f.dbl}`; if (f.index === null) setup.seats.push(seat); else setup.seats[f.index] = seat; dlg.close(); saveSetup(); },
  skip: () => { release(); closing() ? drawClosing() : drawGame(); },
  fixList: b => fixList(b.v),
  fix: b => { const v = Number(b.v), i = Number(b.i), d = visitsOf(replay(current))[v]?.darts[i]; if (!d) return; fixing = { v, i, mod: d === 'M' || d.endsWith('25') ? 'S' : d[0], part: /[io]$/.exec(d)?.[0] ?? '' }; fixDialog(); },
  fixPart: b => { fixing.part = b.v; fixDialog(); },
  fixMod: b => { fixing.mod = b.v; fixDialog(); },
  fixPick: b => {
    const r = amend(current, fixing.v, fixing.i, b.v); if (!r.dropped) return applyFix(r);
    fixing.result = r;
    openDialog(`<h1>${r.won ? 'Ta lotka kończy leg' : 'Ta zmiana skraca kolejkę'}</h1><p class="note">Po zmianie na ${label(b.v)} ${plural(r.dropped, 'późniejsza lotka zniknie', 'późniejsze lotki znikną', 'późniejszych lotek zniknie')}. Tego nie da się cofnąć.</p><div class="stack"><button class="primary go" data-act="fixSure">Zmień</button>${cancelBtn}</div>`);
  },
  fixSure: () => applyFix(fixing.result),
  send: sendCopy, backupLater: () => { setBackup({ ...backup, skip: unsaved() }); viewHome(); },
  newPlayer: () => nameForm('Nowy gracz', 'new'),
  rename: b => { renaming = b.v ?? filter.player; nameForm('Zmień nazwę gracza', 'rename', players.find(p => p.id === renaming)?.name); },
  start: () => (current?.darts.length ? openDialog(`<h1>Masz niedokończony mecz</h1><p class="note">Rozpoczęcie nowego zakończy go. Rzucone kolejki zostaną w statystykach.</p><div class="stack"><button class="primary go" data-act="startNow">Rozpocznij nowy</button>${cancelBtn}</div>`) : actions.startNow()),
  startNow: () => { if (dlg.open) dlg.close(); if (archive()) startMatch(); },
  mod: b => { release(); mod = mod === b.v ? 'S' : b.v; closing() ? drawClosing() : drawGame(); },
  hit: b => hit(Number(b.n)),
  undo: () => { if (dlg.open) dlg.close(); release(); if (closing()) { drill.darts.pop(); save('drill', drill); mod = 'S'; dropShot(shotId()).catch(() => {}); drawClosing(); cam.giveBack(shotId()); return drawCam(); } undoDart(); dropShot(shotId()).catch(() => {}); save('current', current); mod = 'S'; toastEl.className = ''; drawGame(); cam.giveBack(shotId()); drawCam(); },
  inputSet: b => { input = b.v; camUsual = input === 'cam'; if (!camUsual) { manual = input; save('manual', manual); } save('input', input); const y = scrollY; viewHome(); window.scrollTo(0, y); if (camUsual) { countShots(); navigator.storage?.persist?.(); } },
  camRetry: () => { cam.start(); drawCam(); }, camAgain: () => cam.calibrate(), camDone: () => cam.calibrateDone(), camDrop: () => cam.dropFirst(), camPoint: () => cam.pointBack(), camCancel: () => cam.calibrateDone(true), camMark: () => cam.openMarking(), camClose: () => cam.closeMarking(), camWhole: () => cam.wholeBoard(),
  camOk: () => { const m = cam.marked(); if (m) camDart(m.dart, m.tip); },
  shotsSave: async () => {
    toast('Przygotowuję plik…', 'info', 3000);
    try {
      const all = (await allShots()).sort((a, b) => a.at - b.at), games = new Map([...history, ...training, current, drill].filter(Boolean).map(m => [m.id, m]));
      // saved: lotka po ewentualnej poprawce w meczu
      const info = all.map(({ blob, ...s }) => ({ file: `${s.id}.jpg`, ...s, saved: games.get(s.game)?.darts?.[s.n] ?? null }));
      const file = await zip([{ name: 'opis.json', data: new Blob([JSON.stringify({ version: 1, corners: CORNERS.map(c => c.mm), shots: info })]) }, ...all.map(s => ({ name: `${s.id}.jpg`, data: s.blob }))]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = `dart-zdjecia-${new Date().toLocaleDateString('sv')}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch { toast('Nie udało się przygotować pliku.', 'info', 3500); }
  },
  shotsClear: () => openDialog(`<h1>Usunąć zdjęcia?</h1><p class="note">Znikną wszystkie zebrane zdjęcia lotek. Mecze i statystyki zostaną. Tego nie da się cofnąć.</p><div class="stack"><button data-act="shotsSave">Najpierw zapisz do pliku</button><button class="danger" data-act="shotsClearNow">Usuń zdjęcia</button>${cancelBtn}</div>`),
  shotsClearNow: async () => { try { await clearShots(); toast('Zdjęcia usunięte', 'info', 2000); } catch { toast('Nie udało się usunąć zdjęć.', 'info', 3000); } dlg.close(); countShots(); },
  input: b => { input = b.v; if (input !== 'cam') { manual = input; save('manual', manual); } save('input', camUsual ? 'cam' : input); closing() ? viewClosing() : viewGame(); },
  matchStats: () => openDialog(`<h1>Ten mecz</h1>${summary(current)}<div class="stack"><button class="primary go" data-act="close">Wróć do gry</button></div>`),
  quit: () => openDialog(`<h1>Zakończyć mecz?</h1><div class="stack"><button class="primary go" data-act="pause">Dokończę później</button><button data-act="finish">Zakończ i zachowaj w statystykach</button><button class="danger" data-act="discard">Usuń ten mecz</button><button class="plain" data-act="close">Wróć do gry</button></div>`),
  pause: () => { dlg.close(); go(''); },
  finish: () => { if (archive()) { dlg.close(); go(''); } },
  rematch: () => { const { cfg, players: ps } = current; if (!archive()) return; dlg.close(); const next = ps.map(p => (p.auto ? { ...autoBot([p.auto], p.dbl, cfg.doubleOut) } : p)); current = { id: uid(), startedAt: Date.now(), cfg, darts: [], players: [...next.slice(1), next[0]] }; save('current', current); viewGame(); },
  discard: () => { current = null; save('current', null); dlg.close(); go(''); },
  hitsOf: b => { document.querySelectorAll('.hits .chips button').forEach((x, i) => x.setAttribute('aria-pressed', i === Number(b.v))); document.querySelectorAll('.hitmap').forEach((x, i) => { x.hidden = i !== Number(b.v); }); },
  openMatch: b => go('mecz-' + b.v), more: () => { shown += 30; const y = scrollY; viewHistory(); window.scrollTo(0, y); },
  delMatch: b => openDialog(`<h1>Usunąć ten mecz?</h1><p class="note">Zniknie z historii i ze statystyk wszystkich graczy. Tego nie da się cofnąć bez kopii danych.</p><div class="stack"><button class="danger" data-act="delMatchNow" data-v="${esc(b.v)}">Usuń mecz</button>${cancelBtn}</div>`),
  delMatchNow: b => { const h = history.filter(m => m.id !== b.v); if (!save('history', h)) return; history = h; dlg.close(); go('historia'); },
  drillSet: b => { drillSetup[b.k] = ['target', 'level', 'score'].includes(b.k) ? Number(b.v) : b.v; if (b.k === 'player') drillSetup.level = 0; const y = scrollY; viewTraining(); window.scrollTo(0, y); },
  drillStart: () => { if (drillSetup.kind === 'close' && drillSetup.pick === 'one' && !canClose(drillSetup.score)) return toast('Tego wyniku nie da się zamknąć jedną kolejką.', 'info', 3000); if (drill?.hits || drill?.darts?.length) { if (!save('training', [...training, drill])) return; training = [...training, drill]; } drill = drillSetup.kind === 'close' ? newClosing() : { id: uid(), player: drillSetup.player, at: Date.now(), mode: drillSetup.mode, target: drillSetup.target, hits: '' }; save('drill', drill); go('rzuty'); },
  drillResume: () => go('rzuty'),
  drillClear: () => {
    const close = drillSetup.kind === 'close', going = drill && ofDrill(drill, drillSetup);
    openDialog(`<h1>Wyzerować wyniki?</h1><p class="note">Znikną wszystkie wyniki treningu „${close ? 'Zamknięcia' : 'Podwójne'}” gracza ${esc(players.find(p => p.id === drillSetup.player)?.name ?? '')}${close ? ', a poziom wróci do 1' : ''}. Mecze i drugi trening zostaną${going ? ', rozpoczęty trening też' : ''}. Tego nie da się cofnąć bez kopii danych.</p><div class="stack"><button data-act="export">Najpierw zapisz kopię</button><button class="danger" data-act="drillClearNow">Wyzeruj</button>${cancelBtn}</div>`);
  },
  drillClearNow: () => {
    const rest = training.filter(t => !ofDrill(t, drillSetup)); if (!save('training', rest)) return;
    training = rest; drillSetup.level = 0; dlg.close(); viewTraining(); window.scrollTo(0, 0); toast('Wyniki wyzerowane', 'info', 2000);
  },
  drillHit: b => { drill.hits += b.v; save('drill', drill); navigator.vibrate?.(12); if (drillDone(drill)) endDrill(); else viewDrill(); },
  drillUndo: () => { drill.hits = drill.hits.slice(0, -1); save('drill', drill); viewDrill(); },
  drillQuit: () => (closing() ? endClosing() : endDrill()),
  closeSave: () => { drillSetup.level = 0; endClosing(); },
  closeAgain: () => { const pick = drill.mode, score = drill.plan[0]; if (!keepClosing()) return; Object.assign(drillSetup, { kind: 'close', player: training.at(-1).player, pick, level: 0, ...(pick === 'one' ? { score } : {}) }); drill = newClosing(); save('drill', drill); viewClosing(); },
  // po zmianie części jej początek jest tuż pod przyklejonymi przyciskami
  statPart: b => { const el = $('.parts'), y = scrollY; el.style.position = 'static'; const top = el.getBoundingClientRect().top + y; statPart = b.v; viewStats(); window.scrollTo(0, Math.min(y, top)); },
  filter: b => { filter[b.k] = b.k === 'player' ? b.v : Number(b.v); viewStats(); },
  delPlayer: () => { const p = players.find(x => x.id === filter.player); openDialog(`<h1>Usunąć gracza ${esc(p.name)}?</h1><p class="note">Zniknie z listy razem ze swoimi statystykami. Wyniki pozostałych graczy się nie zmienią. Tego nie da się cofnąć bez kopii danych.${current?.players.some(x => x.id === p.id) ? ' Trwający mecz możesz dokończyć, ale nie trafi on do statystyk tego gracza.' : ''}</p><div class="stack"><button data-act="export">Najpierw zapisz kopię</button><button class="danger" data-act="delPlayerNow">Usuń gracza</button>${cancelBtn}</div>`); },
  delPlayerNow: () => {
    const id = filter.player, h = forget(history, id);
    if (players.length < 2 || !save('history', h)) return;
    history = h; training = training.filter(t => t.player !== id); save('training', training); if (drill?.player === id) { drill = null; save('drill', null); }
    players = players.filter(p => p.id !== id); save('players', players);
    delete goals[id]; save('goals', goals);
    setup.seats = setup.seats.filter(s => s !== id); if (!setup.seats.some(s => !isBot(s))) setup.seats.unshift(players[0].id);
    save('setup', setup);
    if (current) { current.players = current.players.map(p => (p.id === id ? { id: null, name: nameOf(p) } : p)); save('current', current); }
    filter.player = players[0].id; dlg.close(); viewStats(); window.scrollTo(0, 0); toast('Gracz usunięty', 'info', 2000);
  },
  clear: () => { const n = esc(players.find(p => p.id === filter.player)?.name ?? ''); openDialog(`<h1>Wyczyścić statystyki?</h1><p class="note">Znikną mecze i wyniki treningów. Tego nie da się cofnąć bez kopii danych. Nazwy graczy zostaną${current?.darts.length ? ', trwający mecz też' : ''}.</p><div class="stack"><button data-act="export">Najpierw zapisz kopię</button><button class="danger" data-act="clearNow" data-v="one">Wyczyść tylko: ${n}</button><button class="danger" data-act="clearNow" data-v="all">Wyczyść wszystkich graczy</button>${cancelBtn}</div>`); },
  clearNow: b => { const h = b.v === 'all' ? [] : forget(history, filter.player); if (!save('history', h)) return; history = h; training = b.v === 'all' ? [] : training.filter(t => t.player !== filter.player); save('training', training); setBackup({ ...backup, skip: 0 }); dlg.close(); viewStats(); window.scrollTo(0, 0); toast('Statystyki wyczyszczone', 'info', 2000); },
  goal: () => { goalForm = { ...(goals[filter.player] ?? { kind: 'avg', value: goalDefault('avg') }) }; goalDialog(); },
  goalKind: b => { if (b.v === goalForm.kind) return; const g = goals[filter.player]; goalForm = g?.kind === b.v ? { ...g } : { kind: b.v, value: goalDefault(b.v) }; goalDialog(); },
  goalSave: () => setGoal({ ...goalForm }), goalDrop: () => setGoal(null),
  export: exportData, import: () => $('#file').click(),
};
document.addEventListener('click', e => { if (Date.now() < guardUntil && dlg.contains(e.target)) return; const b = e.target.closest('[data-act]'); if (b && !b.disabled) actions[b.dataset.act](b.dataset); });
document.addEventListener('change', e => { if (e.target.id === 'closeScore') { drillSetup.score = Math.round(Number(e.target.value)); const y = scrollY; viewTraining(); window.scrollTo(0, y); } });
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
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#zoom, #cam')) e.preventDefault(); });
document.addEventListener('pointerup', e => { if (e.pointerId !== aiming) return; const d = aim(e); endAim(); if (d) throwDart(d); });
// Bez tego przeglądarka dosyła po dotknięciu tarczy jeszcze kliknięcie, które trafiało w przycisk otwartego właśnie okienka.
document.addEventListener('touchend', e => { if (e.cancelable && e.target.closest?.('#zoom, #cam')) e.preventDefault(); }, { passive: false });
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
  const inGame = (location.hash === '#gra' && current) || (location.hash === '#rzuty' && drill);
  try {
    if (inGame && document.visibilityState === 'visible') { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); }
    else { await lock?.release(); lock = null; }
  } catch { /* np. tryb oszczędzania baterii */ }
}
function render() {
  if (dlg.open) dlg.close();
  toastEl.className = ''; endAim(); clearTimeout(botTimer); release(); cam.stop(); cam.forgetQueue();
  if (camUsual) input = 'cam';
  const h = location.hash.slice(1);
  if (h === 'gra' && current) { viewGame(); const st = replay(current); if (st.finished) showWin(st); }
  else if (h === 'statystyki') viewStats();
  else if (h === 'historia') viewHistory();
  else if (h.startsWith('mecz-')) viewMatch(h.slice(5));
  else if (h === 'trening') viewTraining();
  else if (h === 'rzuty' && drill) { drill.kind === 'close' ? viewClosing() : viewDrill(); }
  else { viewHome(); countShots(); }
  window.scrollTo(0, 0); keepAwake();
}
window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', keepAwake);
applyTheme();
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
