// Zdjęcia lotek do nauki rozpoznawania. Zostają w telefonie (IndexedDB), dopóki gracz sam ich nie zapisze do pliku.
let opened;
const db = () => (opened ??= new Promise((ok, no) => {
  const r = indexedDB.open('dart-zdjecia', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('shots', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => { opened = null; no(r.error); };
}));
const run = async (mode, fn) => { const t = (await db()).transaction('shots', mode), q = fn(t.objectStore('shots')); return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const putShot = s => run('readwrite', o => o.put(s));
export const dropShot = id => run('readwrite', o => o.delete(id));
export const clearShots = () => run('readwrite', o => o.clear());
export const allShots = () => run('readonly', o => o.getAll());

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(b) { let c = -1; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
// Archiwum ZIP bez kompresji (zdjęcia JPEG i tak są już skompresowane). files: [{ name, data: Blob }]
export async function zip(files) {
  const out = [], dir = []; let pos = 0;
  for (const { name, data } of files) {
    const nm = new TextEncoder().encode(name), crc = crc32(new Uint8Array(await data.arrayBuffer()));
    const common = v => { v.setUint16(0, 20, true); v.setUint16(8, 33, true); v.setUint32(10, crc, true); v.setUint32(14, data.size, true); v.setUint32(18, data.size, true); v.setUint16(22, nm.length, true); };
    const h = new Uint8Array(30), c = new Uint8Array(46), hv = new DataView(h.buffer), cv = new DataView(c.buffer);
    hv.setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4));
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(c.buffer, 6)); cv.setUint32(42, pos, true);
    out.push(h, nm, data); dir.push(c, nm); pos += 30 + nm.length + data.size;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new Uint8Array(22), v = new DataView(e.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, pos, true);
  return new Blob([...out, ...dir, e], { type: 'application/zip' });
}
