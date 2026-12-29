// Kamera w meczu: podgląd, zaznaczenie tarczy, zdjęcie po każdej lotce i wskazanie czubka palcem.
import { CORNERS, SIDE as N, WIRES, createWatcher, fieldAt, goodCorners, homography, project } from './vision.js';
import { label } from './engine.js';

const TICK = 250, QUEUE_MAX = 6, KEY = 'dart.calib';
const video = document.createElement('video'); video.muted = true; video.playsInline = true;
const small = document.createElement('canvas'); small.width = small.height = N;
const sctx = small.getContext('2d', { willReadFrequently: true }); sctx.imageSmoothingQuality = 'high';
let stream = null, starting = 0, error = '', timer, watcher = createWatcher(), quietUntil = 0, rebase = false;
let calib = null, toMm = null, toImg = null, picking = null; // picking: punkty zaznaczane teraz
const touches = new Map(); let pinch = null; // dwa palce: przybliżanie i przesuwanie
let queue = [], finger = null, on = { change() {} };
let marking = false, mark = null, dragged = null, taken = []; // oznaczanie na pełnym ekranie; taken: ostatnie opisane zdjęcia, do cofnięcia
try { calib = JSON.parse(localStorage.getItem(KEY)); } catch { /* brak zaznaczenia */ }
const solve = () => { const mm = CORNERS.map(c => c.mm); toImg = calib && homography(mm, calib.pts); toMm = calib && homography(calib.pts, mm); };
solve();

const canvas = () => document.querySelector('#cam');
const size = () => [video.videoWidth, video.videoHeight];
const fits = () => calib && calib.w === size()[0] && calib.h === size()[1];
export const state = () => ({ on: !!stream, error, picking: picking?.length ?? null, ready: !!stream && !!fits() && !picking, waiting: queue.length, marking: marking && !!queue.length, known: !!fits() });
export const listen = x => { on = x; };

export async function start() {
  if (stream || starting) return;
  const my = ++starting; error = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw { name: 'NoApi' };
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (my !== starting) return s.getTracks().forEach(t => t.stop());
    stream = s; video.srcObject = s; await video.play();
    s.getVideoTracks()[0].onended = () => { stop(); error = 'Kamera została wyłączona.'; on.change(); };
    if (!stream) return;
    watcher = createWatcher(); if (!fits()) picking = [];
    timer = setInterval(tick, TICK); requestAnimationFrame(draw);
  } catch (e) {
    if (my !== starting) return;
    stop();
    error = e.name === 'NotAllowedError' ? 'Brak zgody na kamerę. Włącz ją w ustawieniach strony w przeglądarce.' : e.name === 'NotFoundError' ? 'To urządzenie nie ma kamery.' : e.name === 'NoApi' ? 'Ta przeglądarka nie daje dostępu do kamery.' : 'Nie udało się włączyć kamery. Może używa jej inna aplikacja.';
  }
  starting = 0; on.change();
}
export function stop() { starting = 0; clearInterval(timer); stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; video.srcObject = null; finger = null; touches.clear(); pinch = null; }
export function forgetQueue() { queue = []; taken = []; marking = false; mark = null; }
export function dropFirst() { queue.shift(); next(); on.change(); }
// Następne zdjęcie do oznaczenia, przybliżone na nową lotkę
function next() { mark = null; unzoom(); if (!queue.length) marking = false; else if (marking) closeUp(); }
function closeUp() {
  const s = queue[0], q = square(s.w, s.h); if (!s.spot) return;
  zoom = { k: Math.min(3.5, Math.max(1, q.side / (s.spot.side * 2.4))), dx: s.spot.x - q.x, dy: s.spot.y - q.y };
}
export function dropRest() { queue = []; next(); }
export function openMarking() { if (!state().ready) return; if (!queue.length) queue.push(grab(false)); marking = true; next(); on.change(); }
export function closeMarking() { marking = false; mark = null; unzoom(); on.change(); }
export function wholeBoard() { if (zoom.k === 1 && !zoom.dx && !zoom.dy) closeUp(); else unzoom(); }
export const marked = () => mark && { dart: fieldAt(project(toMm, mark)), tip: mark.map(v => Math.round(v * 10) / 10) };
// Cofnięta lotka: jej zdjęcie wraca do oznaczenia
export function giveBack(id) { if (taken.at(-1)?.id !== id) return; queue.unshift(taken.pop()); next(); on.change(); }
export function pointBack() { picking?.pop(); on.change(); }
export function calibrate() { picking = []; forgetQueue(); unzoom(); on.change(); }
export function calibrateDone(cancel) {
  if (cancel || picking?.length !== 4) { if (fits()) picking = null; return on.change(); }
  const [w, h] = size(); calib = { w, h, pts: picking }; picking = null; solve();
  try { localStorage.setItem(KEY, JSON.stringify(calib)); } catch { /* zostaje do zamknięcia aplikacji */ }
  watcher = createWatcher(); unzoom(); on.change();
}
// Dotknięcie telefonu na kiju rusza obrazem, więc przez chwilę nie szukamy lotek
export function touched() { quietUntil = Date.now() + 1200; rebase = true; }
export function visitDone() { if (!queue.length) watcher.visitDone(); }

function grab(auto) {
  const [w, h] = size(), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(video, 0, 0);
  return { img: c, w, h, auto, at: Date.now(), pts: calib.pts, spot: null };
}
export function shoot(auto = false) { if (!state().ready || queue.length >= QUEUE_MAX) return; const s = grab(auto); if (auto && watcher.spot) { const q = square(s.w, s.h), k = q.side / N, p = watcher.spot; s.spot = { x: q.x - q.side / 2 + p.x * k, y: q.y - q.side / 2 + p.y * k, side: p.side * k }; } queue.push(s); on.change(); }
// Zdjęcie czekające na opis, do zapisania w pamięci
export async function take(id) {
  const s = queue.shift(); if (!s) return null;
  s.id = id; taken = [...taken, s].slice(-3); next();
  const blob = await new Promise(r => s.img.toBlob(r, 'image/jpeg', 0.9));
  return { blob, spot: s.spot, w: s.w, h: s.h, auto: s.auto, at: s.at, pts: s.pts };
}

function tick() {
  if (!state().ready || document.hidden || Date.now() < quietUntil) return;
  if (rebase) { watcher.rebase(); rebase = false; }
  const q = square(...size()); sctx.drawImage(video, q.x - q.side / 2, q.y - q.side / 2, q.side, q.side, 0, 0, N, N);
  const d = sctx.getImageData(0, 0, N, N).data, px = N * N, g = new Uint8Array(px * 3);
  for (let i = 0; i < px; i++) for (let c = 0; c < 3; c++) g[c * px + i] = d[i * 4 + c];
  const e = watcher.feed(g);
  if (e === 'dart') shoot(true); else if (e) on.change(e);
}

// Środek i bok kwadratu z samą tarczą i numerami, a przed zaznaczeniem środek całej klatki
function square(w, h) {
  if (picking || !toImg) return { x: w / 2, y: h / 2, side: Math.min(w, h), bw: w, bh: h };
  const p = Array.from({ length: 24 }, (_, i) => project(toImg, [208 * Math.cos(i * Math.PI / 12), 208 * Math.sin(i * Math.PI / 12)]));
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, side: Math.max(x1 - x0, y1 - y0), bw: x1 - x0, bh: y1 - y0 };
}
// Przybliżenie dwoma palcami: k razy, przesunięte o dx, dy pikseli obrazu
let zoom = { k: 1, dx: 0, dy: 0 };
const unzoom = () => { zoom = { k: 1, dx: 0, dy: 0 }; };
function layout() {
  const c = canvas(), s = marking ? queue[0] : null, [w, h] = s ? [s.w, s.h] : size(), q = square(w, h), cw = c.clientWidth, ch = c.clientHeight;
  const k = Math.min(cw / q.bw, ch / q.bh) * zoom.k, vw = cw / k, vh = ch / k;
  return { src: s?.img ?? video, w, h, k, vw, vh, x: q.x + zoom.dx - vw / 2, y: q.y + zoom.dy - vh / 2 };
}
const point = e => {
  const r = canvas().getBoundingClientRect(), l = layout(), x = e.clientX - r.left, y = e.clientY - r.top, p = [x / l.k + l.x, y / l.k + l.y];
  return x < 0 || y < 0 || x > r.width || y > r.height || p[0] < 0 || p[1] < 0 || p[0] > l.w || p[1] > l.h ? null : p;
};
// Miejsce punktu obrazu na ekranie
export const onScreen = p => { const r = canvas().getBoundingClientRect(), l = layout(); return [r.left + (p[0] - l.x) * l.k, r.top + (p[1] - l.y) * l.k]; };

let drawn = 0;
function draw(t) {
  if (!stream) return;
  requestAnimationFrame(draw);
  const c = canvas(); if (!c || t - drawn < 60 || !size()[0]) return; drawn = t;
  const dpr = Math.min(2, devicePixelRatio || 1), cw = c.clientWidth, ch = c.clientHeight;
  if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
  const g = c.getContext('2d'), l = layout(), X = p => [(p[0] - l.x) * l.k, (p[1] - l.y) * l.k];
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
  g.drawImage(l.src, ...X([0, 0]), l.w * l.k, l.h * l.k);
  if (picking && !picking.length && zoom.k === 1) { g.beginPath(); g.arc(cw / 2, ch / 2, (Math.min(l.w, l.h) * l.k) / 2 - 5, 0, 7); g.setLineDash([8, 7]); g.lineWidth = 2; g.strokeStyle = '#ffd84d'; g.stroke(); g.setLineDash([]); }
  const h = picking ? (picking.length === 4 ? homography(CORNERS.map(q => q.mm), picking) : null) : toImg;
  if (h) { g.beginPath(); for (const line of WIRES) line.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...X(project(h, p)))); g.lineWidth = 1; g.strokeStyle = picking ? '#7dff9a' : '#7dff9a88'; g.stroke(); }
  picking?.forEach((p, i) => { const [x, y] = X(p); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#ffd84d'; g.fill(); g.fillStyle = '#111'; g.font = '700 12px sans-serif'; g.textAlign = 'center'; g.fillText(i + 1, x, y + 4); });
  if (mark && !finger) { const [x, y] = X(mark); for (const [w, s] of [[4, '#000'], [2, '#ffd84d']]) { g.lineWidth = w; g.strokeStyle = s; g.beginPath(); g.arc(x, y, 13, 0, 7); g.moveTo(x - 20, y); g.lineTo(x - 5, y); g.moveTo(x + 5, y); g.lineTo(x + 20, y); g.moveTo(x, y - 20); g.lineTo(x, y - 5); g.moveTo(x, y + 5); g.lineTo(x, y + 20); g.stroke(); } }
  if (finger?.p && (marking || picking)) lens(g, l, finger.p, X(finger.p), cw);
}
// Lupa w rogu po przeciwnej stronie palca
function lens(g, l, p, [fx], cw) {
  const R = 62, cx = fx > cw / 2 ? R + 6 : cw - R - 6, cy = R + 6, z = (zoom.k > 2 ? 1.8 : 3) * l.k;
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fillStyle = '#000'; g.fill(); g.clip();
  g.drawImage(l.src, p[0] - R / z, p[1] - R / z, (2 * R) / z, (2 * R) / z, cx - R, cy - R, 2 * R, 2 * R); g.restore();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
  g.strokeStyle = '#ffd84d'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx - 14, cy); g.lineTo(cx + 14, cy); g.moveTo(cx, cy - 14); g.lineTo(cx, cy + 14); g.stroke();
  if (picking) return;
  const d = fieldAt(project(toMm, p)), t = d === 'M' ? 'Pudło' : label(d);
  g.font = '700 24px sans-serif'; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeText(t, cx, cy + R + 24); g.fillStyle = '#fff'; g.fillText(t, cx, cy + R + 24);
}

const pair = () => { const [a, b] = touches.values(), r = canvas().getBoundingClientRect(); return { d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), x: (a[0] + b[0]) / 2 - r.left - r.width / 2, y: (a[1] + b[1]) / 2 - r.top - r.height / 2 }; };
function startPinch() { pinch = { ...pair(), zoom: { ...zoom }, k: layout().k }; }
function movePinch() {
  const now = pair(), l = layout(), s = Math.min(8, Math.max(0.7, (pinch.zoom.k * now.d) / pinch.d)), k = (pinch.k * s) / pinch.zoom.k;
  // punkt obrazu między palcami zostaje między palcami
  const lim = v => Math.max(-l.w, Math.min(l.w, v));
  zoom = { k: s, dx: lim(pinch.zoom.dx + pinch.x / pinch.k - now.x / k), dy: lim(pinch.zoom.dy + pinch.y / pinch.k - now.y / k) };
}
function lift(e) { touches.delete(e.pointerId); if (!touches.size && pinch) { pinch = null; on.change(); } }
const mine = e => e.target.id === 'cam' && stream && (state().ready || picking);
document.addEventListener('pointerdown', e => {
  if (stream) touched();
  if (e.button !== 0 || e.target.id !== 'cam' || !stream || !size()[0] || touches.size > 1) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    finger = null; e.target.setPointerCapture(e.pointerId); return startPinch();
  }
  if (pinch || !mine(e)) return;
  // dotknięcie zaznaczonego już punktu pozwala go przesunąć
  const near = picking ? picking.findIndex(p => { const [x, y] = onScreen(p); return Math.hypot(x - e.clientX, y - e.clientY) < 32; }) : -1;
  if (picking?.length === 4 && near < 0) return;
  dragged = near < 0 ? null : near; finger = { id: e.pointerId, p: point(e) }; e.target.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]); if (pinch && touches.size === 2) movePinch(); else if (finger?.id === e.pointerId) finger.p = point(e); });
document.addEventListener('pointercancel', e => { lift(e); if (finger?.id === e.pointerId) { finger = null; on.change(); } });
document.addEventListener('pointerup', e => {
  if (stream) touched();
  lift(e); if (finger?.id !== e.pointerId) return;
  const p = canvas() && point(e); finger = null;
  if (!p) return on.change();
  if (!picking) { if (!marking) return openMarking(); mark = p; return on.change(); }
  if (dragged === null) picking.push(p); else picking[dragged] = p;
  if (picking.length === 4 && !goodCorners(picking)) { picking = []; return on.change('bad'); }
  on.change();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (stream) { stop(); } } else on.change('back'); });
