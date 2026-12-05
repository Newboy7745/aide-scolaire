// Générateur d'exercices et d'évaluations à partir du texte d'une leçon ou d'un devoir.
// Aucune IA en ligne : des règles simples repèrent calculs, définitions, tableaux de conjugaison, phrases, listes de mots.
import { rng } from './exercises.js';
import { cleanText } from './clean.js';

const STOP = new Set('dans avec pour mais comme leurs notre votre cette cettes ceux celle celui sont être avoir fait faire plus tout tous toute toutes elles ils nous vous alors aussi donc ainsi entre après avant depuis sans sous chez vers très bien peut peuvent doit doivent quand lorsque parce puis encore même autre autres chaque quelque'.split(' '));
const PRON = '(?:je|j\'|j’|tu|il|elle|on|nous|vous|ils|elles)';
const fmt = (n) => Number(n).toLocaleString('fr-FR');
const shuffle = (r, a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
const lo = (s) => String(s).toLowerCase().replace(/[’]/g, "'");

/* Un texte tiré d'un PDF ou d'une photo peut être abîmé : on ne fabrique de question qu'avec une vraie phrase française */
const VOW = /[aeiouyàâäéèêëîïôöùûüœ]/i;
const SHORT = new Set('le la les un une de du des en et ou on il se ce au ne ni si sa ses son ma mes mon ta tu te me je à y a l d n s c qu par sur pas que qui est ont va vu eu lu ça là où aux ils nos vos'.split(' '));
export function sane(t) {
  const s = String(t || '');
  if (/(?:\b\p{Lu}{3,}\b\s+){1}\p{Lu}{3,}\b/u.test(s)) return false; // suite de mots en majuscules (titre collé)
  if ((s.match(/[.!?…]\s+\p{L}/gu) || []).length >= 1 && !/^[^.!?…]*[.!?…»)]?\s*$/.test(s)) return false; // plusieurs phrases collées
  const caps = s.match(/(?<=\p{Ll}\s)\p{Lu}\p{Ll}+/gu) || []; // majuscule au milieu d'une phrase : un nom propre passe, pas deux ni un petit mot
  if (caps.length > 1 || caps.some((w) => SHORT.has(w.toLowerCase()) || /^(pour|dans|avec|sous|vers|chez|entre|comme|mais|donc|quand|sans|dont)$/i.test(w))) return false;
  const words = s.replace(/[.,;:!?«»"()…]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  for (const w of words) {
    const x = w.replace(/^[lLdDjJnNsScCmMtT]['’]/, ''); if (!x || /\d/.test(x)) continue;
    if (/[^\p{L}'’-]/u.test(x)) return false;
    if (x.length >= 3 && !VOW.test(x)) return false;
    if (x.length <= 2 && !SHORT.has(x.toLowerCase())) return false;
    if (/(.)\1\1/.test(x)) return false;
  }
  return true;
}

/* ---- calculs : on garde ceux du texte, et on en invente d'autres de même taille ---- */
function arith(lines, r) {
  const out = []; const seen = new Set();
  const add = (it) => { if (!seen.has(it.q)) { seen.add(it.q); out.push(it); } };
  const num = (d) => { const lo2 = 10 ** (d - 1); return ri(r, d === 1 ? 2 : lo2, 10 ** d - 1); };
  for (const line of lines) {
    const re = /(\d+)\s*([x×*÷+−])\s*(\d+)|(\d+)\s+-\s+(\d+)/g; let m;
    while ((m = re.exec(line))) {
      const a = Number(m[1] ?? m[4]); let op = m[2] ?? '−'; const b = Number(m[3] ?? m[5]);
      if (op === 'x' || op === '*') op = '×';
      if (a > 1e7 || b > 1e7) continue;
      const da = String(a).length, db = String(b).length;
      const mk = (x, y) => op === '×' ? { q: `${fmt(x)} × ${fmt(y)} = ?`, a: x * y } : op === '+' ? { q: `${fmt(x)} + ${fmt(y)} = ?`, a: x + y }
        : op === '÷' ? { q: `${fmt(x * y)} ÷ ${fmt(y)} = ?`, a: x } : { q: `${fmt(Math.max(x, y))} − ${fmt(Math.min(x, y))} = ?`, a: Math.abs(x - y) };
      if (op === '÷') { if (!b || a % b) continue; add({ ...mk(a / b, b), type: 'num', kind: 'calc', expl: 'Calcul du texte.' }); }
      else add({ ...mk(a, b), type: 'num', kind: 'calc', expl: 'Calcul du texte.' });
      for (let k = 0; k < 6; k++) {
        const x = num(da), y = num(db);
        if (op === '÷') add({ ...mk(ri(r, 12, 999), Math.max(2, Math.min(num(Math.min(db, 2)), 99))), type: 'num', kind: 'calc', expl: 'Même type de calcul que dans le texte.' });
        else add({ ...mk(x, y), type: 'num', kind: 'calc', expl: 'Même type de calcul que dans le texte.' });
      }
    }
  }
  return out;
}

/* ---- définitions « mot : sens » ---- */
function defs(lines, r) {
  const list = [];
  for (const l of lines) {
    const m = l.match(/^\s*([\p{L}][\p{L}'’ -]{1,28}?)\s*(?::|=|—|–| - )\s+(\p{L}.{9,})$/u);
    if (!m) continue;
    const term = m[1].trim(); const def = m[2].trim().replace(/\s+/g, ' ');
    if (term.split(' ').length > 3 || /^(exercice|défi|devoir|relire|à |a relire|pour|évaluation|cahier)/i.test(term)) continue;
    if (def.length > 150 || !sane(def) || !sane(`${term} est ${term}`) && term.length > 2 && !VOW.test(term)) continue;
    list.push({ term, def });
  }
  const out = [];
  list.forEach((d, i) => {
    out.push({ q: `Quel mot correspond à cette définition ?\n« ${d.def} »`, a: d.term, type: 'text', kind: 'def', expl: `${d.term} : ${d.def}` });
    const others = list.filter((_, j) => j !== i);
    if (others.length >= 3) {
      const opts = shuffle(r, [d.def, ...shuffle(r, others).slice(0, 3).map((o) => o.def)]);
      out.push({ q: `Que veut dire « ${d.term} » ?`, a: d.def, type: 'qcm', opts, kind: 'def', expl: `${d.term} : ${d.def}` });
    }
  });
  return out;
}

/* ---- tableaux de conjugaison « nous chantions » ---- */
function conj(lines) {
  const out = [];
  for (const l of lines) {
    const m = l.trim().match(new RegExp(`^(${PRON})\\s*([\\p{L}'’-]{3,})\\s*[.,;]?$`, 'iu'));
    if (!m) continue;
    const pron = m[1]; const word = m[2]; if (STOP.has(lo(word))) continue;
    const stem = word.slice(0, Math.max(2, word.length - 3));
    const sep = /['’]$/.test(pron) ? '' : ' ';
    out.push({ q: `Complète le verbe :\n« ${pron}${sep}${stem}… »`, a: word, alt: [word.slice(stem.length)], type: 'text', kind: 'conj', expl: `${pron}${sep}${word}` });
  }
  return out;
}

/* ---- phrases à trous ---- */
function cloze(lines, r) {
  const out = [];
  for (const l of lines) {
    const t = l.trim();
    if (t.length < 40 || /^## /.test(t) || /^\d+\s*[.)]\s*$/.test(t)) continue;
    if (/^[\p{L}][\p{L}'’ -]{1,28}?\s*(?::|=|—|–)\s/u.test(t) || (t.match(/,/g) || []).length >= 3) continue;
    if (/\d/.test(t) || !/[.!?»]$/.test(t) || !sane(t)) continue; // vraies phrases seulement
    const words = t.split(/\s+/); if (words.length < 6) continue;
    const idx = words.map((w, i) => ({ w: w.replace(/^[«("'’]+|[»)".,;:!?'’]+$/g, ''), i })).filter(({ w, i }) => i > 0 && /^\p{Ll}{5,}$/u.test(w) && !STOP.has(w));
    if (!idx.length) continue;
    const top = idx.sort((x, y) => y.w.length - x.w.length).slice(0, 3); const pick = top[Math.floor(r() * top.length)];
    const shown = words.map((w, i) => (i === pick.i ? w.replace(pick.w, '______') : w)).join(' ');
    out.push({ q: `Complète la phrase :\n${shown}\n(le mot commence par « ${pick.w[0]} » et a ${pick.w.length} lettres)`, a: pick.w, type: 'text', kind: 'cloze', expl: t });
  }
  return out;
}

/* ---- listes de mots à ranger dans l'ordre alphabétique ---- */
function ordre(lines, r) {
  const out = [];
  for (const l of lines) {
    const parts = l.replace(/^[^:]*:\s*/, '').split(/\s*[,;]\s*/).map((x) => x.replace(/[.]$/, '').trim()).filter(Boolean);
    if (parts.length < 4 || parts.some((p) => !/^\p{L}{3,16}$/u.test(p))) continue;
    const four = shuffle(r, parts).slice(0, 4);
    const sorted = [...four].sort((a, b) => a.localeCompare(b, 'fr'));
    out.push({ q: `Range ces mots dans l'ordre alphabétique :\n${four.join(' · ')}`, a: sorted.join(', '), type: 'text', loose: true, kind: 'ordre', expl: sorted.join(' → ') });
  }
  return out;
}

const SECS = { calc: 'Calculs', def: 'Vocabulaire et définitions', conj: 'Conjugaison', cloze: 'Phrases à compléter', ordre: 'Ordre alphabétique' };
// Comme sur les fiches : des parties titrées (calculs, vocabulaire, conjugaison…), les questions d'une même partie regroupées
export function generate(text, { seed = 1, n = 10 } = {}) {
  const r = rng(seed);
  const lines = cleanText(text).split('\n').map((x) => x.trim()).filter(Boolean);
  const pools = [arith(lines, r), defs(lines, r), conj(lines), ordre(lines, r), cloze(lines, r)].map((p) => shuffle(r, p));
  pools[0].sort((x, y) => (y.expl === 'Calcul du texte.') - (x.expl === 'Calcul du texte.')); // les calculs du devoir d'abord
  const out = []; const seen = new Set();
  for (let k = 0; out.length < n; k++) {
    let any = false;
    for (const p of pools) { const it = p[k]; if (it) { any = true; if (!seen.has(it.q) && out.length < n) { seen.add(it.q); out.push(it); } } }
    if (!any) break;
  }
  const order = Object.keys(SECS); const grouped = []; let part = 0;
  order.forEach((kd) => { const list = out.filter((it) => it.kind === kd); if (list.length) { part += 1; list.forEach((it) => grouped.push({ ...it, sec: SECS[kd], part })); } });
  return grouped;
}
const CACHE = new Map();
export function genCountText(text) {
  const t = String(text || ''); const k = t.length + ':' + t.slice(0, 40);
  if (!CACHE.has(k)) CACHE.set(k, generate(t, { seed: 1, n: 20 }).length);
  return CACHE.get(k);
}
export const genCount = (x) => genCountText(x.text);
