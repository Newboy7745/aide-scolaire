// Exercices de calcul générés (originaux) : mêmes questions à chaque reprise grâce à une "graine" enregistrée
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

const MAXI = { CP: 20, CE1: 100, CE2: 1000, CM1: 10000, CM2: 100000 };
const fmtN = (n) => n.toLocaleString('fr-FR');

export const SERIES = [
  { id: 'calc', nom: 'Additions et soustractions', ic: '➕', niveaux: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
  { id: 'poser', nom: 'Opérations posées', ic: '🧮', niveaux: ['CE1', 'CE2', 'CM1', 'CM2'] },
  { id: 'trous', nom: 'Calculs à trous', ic: '🕳️', niveaux: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
  { id: 'decomp', nom: 'Les maisons des nombres (décompositions)', ic: '🏠', niveaux: ['CP', 'CE1'] },
  { id: 'compare', nom: 'Comparer des nombres', ic: '⚖️', niveaux: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
  { id: 'tables', nom: 'Tables de multiplication', ic: '✖️', niveaux: ['CE1', 'CE2', 'CM1', 'CM2'] },
  { id: 'probleme', nom: 'Petits problèmes', ic: '🧩', niveaux: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
];
export const seriesPour = (niveau) => SERIES.filter((s) => s.niveaux.includes(niveau));

const THEMES = [['livres', 'sur l\'étagère'], ['crayons', 'dans la trousse'], ['autocollants', 'dans l\'album'], ['petites voitures', 'dans la boîte'], ['billes', 'dans le sac'], ['cartes', 'dans la pochette']];

function one(id, niveau, r) {
  const M = MAXI[niveau] || 20;
  if (id === 'calc') {
    const add = r() < 0.5;
    if (add) { const a = ri(r, 1, M - 1), b = ri(r, 1, M - a); return { q: `${fmtN(a)} + ${fmtN(b)} = ?`, a: a + b, type: 'num' }; }
    const a = ri(r, 2, M), b = ri(r, 1, a); return { q: `${fmtN(a)} − ${fmtN(b)} = ?`, a: a - b, type: 'num' };
  }
  if (id === 'poser') {
    const lv = { CE1: [0, 1], CE2: [0, 1, 2, 2], CM1: [0, 1, 2, 3, 3], CM2: [0, 1, 2, 3, 3, 3] }[niveau] || [0, 1];
    const kind = pick(r, lv); const fm = fmtN;
    if (kind === 0) { const hi = niveau === 'CE1' ? 99 : niveau === 'CE2' ? 999 : niveau === 'CM1' ? 9999 : 99999; const a = ri(r, 12, hi - 11), b = ri(r, 11, hi - a); return { q: `${fm(a)} + ${fm(b)} = ?`, a: a + b, type: 'num' }; }
    if (kind === 1) { const hi = niveau === 'CE1' ? 99 : niveau === 'CE2' ? 999 : niveau === 'CM1' ? 9999 : 99999; const a = ri(r, 30, hi), b = ri(r, 11, a - 1); return { q: `${fm(a)} − ${fm(b)} = ?`, a: a - b, type: 'num' }; }
    if (kind === 2) { const a = niveau === 'CE2' ? ri(r, 12, 99) : niveau === 'CM1' ? ri(r, 100, 999) : ri(r, 1000, 9999); const b = niveau === 'CE2' ? ri(r, 3, 9) : niveau === 'CM1' ? ri(r, 12, 59) : ri(r, 12, 99); return { q: `${fm(a)} × ${fm(b)} = ?`, a: a * b, type: 'num' }; }
    const y = niveau === 'CM2' ? ri(r, 12, 49) : ri(r, 3, 9); const qt = niveau === 'CM2' ? ri(r, 120, 899) : ri(r, 40, 399); const rest = r() < 0.5 ? 0 : ri(r, 1, y - 1); const x = qt * y + rest;
    return rest ? { q: `${fm(x)} ÷ ${fm(y)} (quotient et reste)`, type: 'pose', op: '÷', x, y, a: qt, r: rest } : { q: `${fm(x)} ÷ ${fm(y)} = ?`, a: qt, type: 'num' };
  }
  if (id === 'trous') {
    const t = ri(r, 3, M), a = ri(r, 1, t - 1), form = ri(r, 0, 3);
    if (form === 0) return { q: `${fmtN(a)} + ? = ${fmtN(t)}`, a: t - a, type: 'num' };
    if (form === 1) return { q: `? + ${fmtN(a)} = ${fmtN(t)}`, a: t - a, type: 'num' };
    if (form === 2) return { q: `${fmtN(t)} − ? = ${fmtN(a)}`, a: t - a, type: 'num' };
    return { q: `? − ${fmtN(a)} = ${fmtN(t - a)}`, a: t, type: 'num' };
  }
  if (id === 'decomp') {
    const n = niveau === 'CP' ? pick(r, [4, 5, 6, 7, 8, 9, 10]) : pick(r, [10, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    const a = ri(r, 0, n);
    return r() < 0.5 ? { q: `${n} = ${a} + ?`, a: n - a, type: 'num' } : { q: `${n} − ${a} = ?`, a: n - a, type: 'num' };
  }
  if (id === 'compare') {
    const a = ri(r, 0, M), b = r() < 0.2 ? a : Math.max(0, a + ri(r, -Math.max(3, M / 10 | 0), Math.max(3, M / 10 | 0)));
    return { q: `${fmtN(a)}  ?  ${fmtN(b)}`, a: a < b ? '<' : a > b ? '>' : '=', type: 'cmp' };
  }
  if (id === 'tables') {
    const tb = niveau === 'CE1' ? pick(r, [2, 5, 10]) : pick(r, niveau === 'CE2' ? [2, 3, 4, 5, 6, 7, 8, 9, 10] : [3, 4, 6, 7, 8, 9, 11, 12]);
    const k = ri(r, 1, 10); return { q: `${k} × ${tb} = ?`, a: k * tb, type: 'num' };
  }
  // problème
  const [obj, lieu] = pick(r, THEMES); const kind = ri(r, 0, 3);
  const lim = Math.min(M, 99);
  if (kind === 0) { const a = ri(r, 3, lim), b = ri(r, 1, a - 1); return { q: `Il y a ${a} ${obj} ${lieu}. On en retire ${b}. Combien en reste-t-il ?`, a: a - b, type: 'num' }; }
  if (kind === 1) { const a = ri(r, 1, lim - 1), b = ri(r, 1, lim - a); return { q: `Il y a ${a} ${obj} ${lieu}, puis on en ajoute ${b}. Combien y en a-t-il maintenant ?`, a: a + b, type: 'num' }; }
  if (kind === 2) { const t = ri(r, 4, lim), a = ri(r, 1, t - 1); return { q: `Il y a ${t} ${obj} en tout. ${a} sont ${lieu}, les autres sont ailleurs. Combien sont ailleurs ?`, a: t - a, type: 'num' }; }
  const tb = niveau === 'CP' ? 2 : niveau === 'CE1' ? pick(r, [2, 5, 10]) : ri(r, 2, 9), k = ri(r, 2, niveau === 'CP' ? 5 : 9);
  return { q: `Dans chaque boîte, il y a ${tb} ${obj}. Combien y en a-t-il dans ${k} boîtes ?`, a: k * tb, type: 'num' };
}

export function makeSerie(id, niveau, seed, n = 10) {
  const r = rng(seed);
  return Array.from({ length: n }, () => one(id, niveau, r));
}
const clean = (x) => String(x ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.;:!]+$/, '');
export function checkAnswer(item, raw) {
  if (item.type === 'pose') { const [q, rs = ''] = String(raw).split(';'); return Number(q) === item.a && (item.r === undefined || (rs !== '' && Number(rs) === item.r)); }
  if (item.type === 'cmp') return String(raw).trim() === item.a;
  if (item.type === 'qcm') return String(raw) === String(item.a);
  if (item.type === 'text') {
    const strip = (x) => (item.loose ? clean(x).replace(/[^\p{L}]/gu, '') : clean(x));
    const v = strip(raw); return v !== '' && [item.a, ...(item.alt || [])].some((c) => strip(c) === v);
  }
  const v = String(raw ?? '').trim().replace(/\s|\u00a0|\u202f/g, '');
  return v !== '' && Number(v.replace(',', '.')) === item.a;
}
export const showAnswer = (item) => item.type === 'pose' ? `${item.a.toLocaleString('fr-FR')}, reste ${item.r}` : (typeof item.a === 'number' ? item.a.toLocaleString('fr-FR') : String(item.a));
