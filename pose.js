// Opérations posées « comme à la main » : addition, soustraction, multiplication, division.
// Le modèle décrit une grille de cases (chiffres fixes ou cases à remplir) ; l'affichage, la correction et la lecture de la réponse en découlent.

const SP = '[\\s\\u00a0\\u202f]';
const NUM = `(\\d[\\d\\u00a0\\u202f ]*)`;
const OPS = { '+': '+', '−': '−', '-': '−', '–': '−', '×': '×', x: '×', '*': '×', '÷': '÷', ':': '÷', '/': '÷' };

const toN = (s) => Number(String(s).replace(/[\s  ]/g, ''));
const fr = (n) => Number(n).toLocaleString('fr-FR');
const tooBig = (x, y) => String(x).length > 7 || String(y).length > 6;
/* « 8 956 × 456 = ? » → { op, x, y } ; nombre manquant (« 4 513 + ? = 9 334 ») → soustraction à poser ; sinon null */
export function parseOp(q) {
  const s = String(q || '');
  let m = s.match(new RegExp(`^${SP}*${NUM}${SP}*([+−\\-–×x*÷:/])${SP}*${NUM}${SP}*=${SP}*\\?${SP}*$`));
  if (m) {
    const x = toN(m[1]); const y = toN(m[3]); const op = OPS[m[2]];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !op) return null;
    if (op === '−' && y > x) return null;
    if (op === '÷' && (y === 0 || x < y || x % y !== 0)) return null;
    if (tooBig(x, y)) return null;
    return { op, x, y };
  }
  const note = (op, x, y) => `Pour trouver le nombre qui manque, on pose ${fr(x)} ${op} ${fr(y)}.`;
  m = s.match(new RegExp(`^${SP}*${NUM}${SP}*([+−\\-–])${SP}*\\?${SP}*=${SP}*${NUM}${SP}*$`)); // a + ? = c   ou   a − ? = c
  if (m) {
    const a = toN(m[1]); const c = toN(m[3]); const plus = OPS[m[2]] === '+';
    const o = plus ? { op: '−', x: c, y: a } : { op: '−', x: a, y: c };
    if (o.y > o.x || tooBig(o.x, o.y)) return null;
    return { ...o, hole: true, note: note('−', o.x, o.y) };
  }
  m = s.match(new RegExp(`^${SP}*\\?${SP}*([+−\\-–])${SP}*${NUM}${SP}*=${SP}*${NUM}${SP}*$`)); // ? + a = c   ou   ? − a = c
  if (m) {
    const a = toN(m[2]); const c = toN(m[3]); const plus = OPS[m[1]] === '+';
    const o = plus ? { op: '−', x: c, y: a } : { op: '+', x: c, y: a };
    if (o.op === '−' && o.y > o.x) return null;
    if (tooBig(o.x, o.y)) return null;
    return { ...o, hole: true, note: note(o.op, o.x, o.y) };
  }
  return null;
}
// Faut-il proposer la pose ? (inutile pour 7 + 8 ou 6 × 7)
export const poseUseful = ({ op, x, y }) => (op === '+' || op === '−') ? x >= 10 && y >= 10 : Math.max(x, y) >= 10 && (op === '÷' || (x >= 10 || y >= 10));

const digits = (n) => String(n).split('');
let SEQ;
const sp = () => ({ t: 'sp' });
const fx = (ch, extra = {}) => ({ t: 'fx', ch, ...extra });
const inp = (id, ex, extra = {}) => ({ t: 'in', id, ex, seq: extra.nos ? 0 : ++SEQ, ...extra });
const rowOf = (n) => Array.from({ length: n }, sp);
// Place des cellules alignées à droite, la dernière en colonne `end` (0 = colonne des signes)
const putRight = (row, end, cells) => { cells.forEach((c, k) => { row[end - cells.length + 1 + k] = c; }); };
const NAMES = ['des unités', 'des dizaines', 'des centaines', 'des milliers', 'des dizaines de mille', 'des centaines de mille', 'des millions'];
const nm = (i) => NAMES[i] || 'suivante';
const RANG = ['', 'des dizaines', 'des centaines', 'des milliers', 'des dizaines de mille', 'des centaines de mille'];

export function buildModel({ op, x, y, r }) {
  SEQ = 0; const rows = []; let ans;
  const xs = digits(x).reverse(); const ys = digits(y).reverse();
  if (op === '+') {
    const res = String(x + y); const W = res.length; const cols = W + 1; const L = Math.max(xs.length, ys.length);
    const carries = []; { let c = 0; for (let i = 0; i < W; i++) { const s = (+xs[i] || 0) + (+ys[i] || 0) + c; c = s >= 10 ? 1 : 0; carries.push(c); } }
    const rc = rowOf(cols); for (let i = 0; i < W - 1; i++) rc[W - i - 1] = inp('c' + i, carries[i] ? '1' : '', { opt: true, small: true, nos: true }); // retenue de la colonne i, écrite au-dessus de la colonne i+1
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('+', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) {
      const g = i >= L ? 'Il reste la retenue : recopie-la.' : `Colonne ${nm(i)} : ${xs[i] || 0} + ${ys[i] || 0}${i && carries[i - 1] ? ' + 1 (retenue)' : ''} = ?  Si ça dépasse 9, écris seulement le chiffre des unités et note la retenue en petit au-dessus de la colonne suivante.`;
      rr[W - i] = inp('r' + i, res[W - 1 - i], { g }); ids.push('r' + i);
    }
    rows.push({ cells: rc, carry: true }, { cells: rx }, { cells: ry }, { rule: true }, { cells: rr, result: true });
    ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  if (op === '−') {
    const res = String(x - y); const W = String(x).length; const cols = W + 1; const rs = res.padStart(W, ' ');
    const ten = [], plus = []; let b = 0;
    for (let i = 0; i < W; i++) { plus.push(b); const d = (+xs[i]) - ((+ys[i] || 0) + b); if (d < 0) { ten.push(1); b = 1; } else { ten.push(0); b = 0; } }
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('−', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    // Les petits 1 s'écrivent juste devant le chiffre concerné : le « 1 » des dizaines devant le chiffre du haut, le « 1 » de compensation devant celui du bas
    for (let i = 0; i < W; i++) {
      if (ten[i]) rx[W - i].pre = inp('t' + i, '1', { opt: true, small: true, nos: true, pos: 'pt' });
      if (plus[i]) { if (!ry[W - i] || ry[W - i].t === 'sp') ry[W - i] = fx(''); ry[W - i].pre = inp('b' + i, '1', { opt: true, small: true, nos: true, pos: 'pb' }); }
    }
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) {
      const top = (+xs[i]) + (ten[i] ? 10 : 0); const bot = (+ys[i] || 0) + plus[i];
      const g = `Colonne ${nm(i)} : ${top} − ${bot} = ?${ten[i] ? ` (${xs[i]} est trop petit : j'ajoute 10 en haut avec un petit 1, et j'ajoute 1 au chiffre du bas dans la colonne suivante)` : ''}${plus[i] ? ' (le 1 de retenue est ajouté au chiffre du bas)' : ''}`;
      rr[W - i] = inp('r' + i, rs[W - 1 - i].trim(), { lead: W - 1 - i < W - res.length, g }); ids.push('r' + i);
    }
    rows.push({ cells: rx }, { cells: ry }, { rule: true }, { cells: rr, result: true });
    ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  if (op === '×') {
    const res = String(x * y); const W = res.length; const xl = xs.length; const S = Math.max(1, xl - 1); const cols = 1 + W + 1 + S; // une colonne vide sépare le calcul des retenues de côté
    const multi = ys.length > 1;
    const side = (row, k) => { for (let j = 0; j < S; j++) row[W + 2 + j] = inp(`s${k}_${j}`, '', { opt: true, small: true, nos: true, free: true, strike: true }); };
    const chain = (d) => { const out = []; let c = 0; for (let j = 0; j < xl; j++) { const t = (+xs[j]) * d + c; out.push(c); c = Math.floor(t / 10); } return out; };
    const mulG = (d, k, i) => {
      if (d === 0) return 'Multiplier par 0 donne toujours 0.';
      if (i < k) return i === 0 ? `Tu multiplies par ${RANG[k]} : on commence par écrire ${'0'.repeat(k)} sous les unités.` : 'Un 0 aussi : on décale d\'un rang.';
      const j = i - k; if (j >= xl) return 'Recopie la retenue.';
      const cin = chain(d)[j];
      return `${xs[j]} × ${d}${cin ? ` + ${cin} (retenue)` : ''} = ?  J'écris le chiffre des unités et je note les dizaines en petit, dans les cases de côté.`;
    };
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('×', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    rows.push({ cells: rx }, { cells: ry }, { rule: true });
    if (multi) {
      // retenues de l'addition finale : juste sous le premier trait, au-dessus des colonnes à additionner
      const ra = rowOf(cols); for (let c = 0; c < W - 1; c++) ra[W - c - 1] = inp(`a${c}`, '', { opt: true, small: true, nos: true, free: true, strike: true });
      rows.push({ cells: ra, carry: true });
      ys.forEach((dd, k) => {
        const d = +dd; const p = String(x * d * 10 ** k); const rp = rowOf(cols);
        const cs = []; for (let i = 0; i < p.length; i++) cs.push(inp(`p${k}_${i}`, p[p.length - 1 - i], { g: mulG(d, k, i) }));
        cs.reverse(); putRight(rp, W, cs); if (k >= 1) rp[0] = fx('+', { sign: true });
        side(rp, k); rows.push({ cells: rp });
      });
      rows.push({ rule: true });
    }
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) {
      const g = multi ? `Colonne ${nm(i)} : additionne les chiffres des lignes dans cette colonne${i ? ', avec la retenue du haut' : ''} = ?` : mulG(+ys[0], 0, i);
      rr[W - i] = inp('r' + i, res[W - 1 - i], { g }); ids.push('r' + i);
    }
    if (!multi) side(rr, 0);
    rows.push({ cells: rr, result: true }); ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  // division : dividende | diviseur, quotient dessous, produits et restes à gauche
  const dx = digits(x); const n = dx.length; let s = 0; while (s < n && Number(dx.slice(0, s + 1).join('')) < y) s++;
  const steps = []; let rem = 0;
  for (let j = s; j < n; j++) { const cur = j === s ? Number(dx.slice(0, s + 1).join('')) : rem * 10 + Number(dx[j]); const q = Math.floor(cur / y); const prod = q * y; rem = cur - prod; steps.push({ j, q, prod, rem, cur }); }
  const RW = Math.max(String(y).length, steps.length); const bar = n + 1; const cols = 1 + n + 1 + RW;
  const r0 = rowOf(cols); dx.forEach((d, k) => { r0[1 + k] = fx(d); }); r0[bar] = { t: 'sp', bar: true }; digits(y).forEach((d, k) => { r0[bar + 1 + k] = fx(d, { under: true }); });
  for (let k = String(y).length; k < RW; k++) r0[bar + 1 + k] = { t: 'sp', under: true };
  rows.push({ cells: r0 }); const qids = []; let lastRem = [];
  const qrow = rowOf(cols); qrow[bar] = { t: 'sp', bar: true };
  const body = [];
  steps.forEach((st, k) => {
    const qc = inp(`q${k}`, String(st.q), { g: `Combien de fois ${fr(y)} dans ${fr(st.cur)} ? Écris le chiffre du quotient.` }); qrow[bar + 1 + k] = qc; qids.push(`q${k}`);
    const pr = rowOf(cols); const ps = String(st.prod); const end = st.j + 1; const pc = []; for (let i = 0; i < ps.length; i++) pc.push(inp(`m${k}_${i}`, ps[ps.length - 1 - i], { g: `${st.q} × ${fr(y)} = ?  Écris le produit sous ${fr(st.cur)}.` }));
    pc.reverse(); putRight(pr, end, pc); pr[end - ps.length] = fx('−', { sign: true });
    const rr = rowOf(cols); const rs = String(st.rem); const rc = []; for (let i = 0; i < rs.length; i++) rc.push(inp(`e${k}_${i}`, rs[rs.length - 1 - i], { g: `${fr(st.cur)} − ${fr(st.prod)} = ?  Le reste doit être plus petit que ${fr(y)}.` }));
    rc.reverse(); putRight(rr, end, rc); if (st.j + 1 < n) rr[end + 1] = fx(dx[st.j + 1], { down: true });
    body.push({ cells: pr }, { sub: [end - ps.length, end] }, { cells: rr });
    if (k === steps.length - 1) lastRem = rc.map((c) => c.id);
  });
  // la ligne du quotient est celle du premier produit
  for (let i = bar; i < cols; i++) body[0].cells[i] = qrow[i];
  rows.push(...body);
  // ordre de saisie : quotient, produit, reste, pour chaque étape (on renumérote dans cet ordre)
  const order = []; steps.forEach((st, k) => { order.push(`q${k}`); for (let i = String(st.prod).length - 1; i >= 0; i--) order.push(`m${k}_${i}`); for (let i = String(st.rem).length - 1; i >= 0; i--) order.push(`e${k}_${i}`); });
  const byId = {}; rows.forEach((rw) => (rw.cells || []).forEach((c) => { if (c.t === 'in') byId[c.id] = c; })); order.forEach((id, i) => { byId[id].seq = i + 1; });
  ans = { q: qids, r: lastRem }; return { op, x, y, r: steps.at(-1).rem, hasRest: r !== undefined, cols, rows, ans, div: true, W: n, RW };
}

/* ---- affichage ---- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// mode : 'edit' (à remplir) | 'check' (corrigé avec les réponses de l'enfant) | 'sol' (solution seule)
export function renderModel(m, vals = {}, mode = 'edit', opts = {}) {
  const cellHtml = (c) => {
    const cls = ['pc']; if (c.ln) cls.push('ln'); if (c.bar) cls.push('bar'); if (c.under) cls.push('under'); if (c.small) cls.push('sm'); if (c.sign) cls.push('sg'); if (c.down) cls.push('dn');
    if (c.t === 'sp') return `<span class="${cls.join(' ')}"></span>`;
    if (c.t === 'fx') return c.pre ? `<span class="${cls.join(' ')} hasp"><span class="pre ${c.pre.pos}">${cellHtml(c.pre)}</span>${esc(c.ch)}</span>` : `<span class="${cls.join(' ')}">${esc(c.ch)}</span>`;
    const v = String(vals[c.id] ?? '').trim();
    const struck = c.strike && vals[c.id + '~'];
    if (mode === 'edit') {
      const live = opts.live ? ` data-ex="${esc(c.ex ?? '')}"${c.opt ? ' data-opt="1"' : ''}` : '';
      const g = opts.live && c.g ? ` data-g="${esc(c.g)}"` : '';
      const inpH = `<input class="${cls.join(' ')} in" inputmode="${opts.pad ? 'none' : 'numeric'}" maxlength="1" autocomplete="off" data-id="${c.id}" data-seq="${c.seq || 0}" aria-label="case" value="${esc(v)}"${live}${g}${c.strike && v ? ' readonly' : ''}>`;
      return c.strike ? `<span class="rc${c.side ? ' side' : ''}${struck ? ' st' : ''}">${inpH}</span>` : inpH;
    }
    const ex = c.ex ?? '';
    let st = '', show = v, hint = '';
    if (c.free) { show = v; st = struck ? 'st' : ''; }
    else if (mode === 'sol') { show = ex; st = c.opt ? 'sol' : 'ok'; }
    else if (v === '' && c.opt && !c.lead) { show = ''; st = ''; }
    else if (v === ex || (v === '' && ex === '')) { st = 'ok'; show = ex; }
    else if (v === '0' && ex === '' && c.lead) { st = 'ok'; show = '0'; }
    else if (opts.reveal === false) { st = 'ko'; show = v; hint = ''; }
    else { st = 'ko'; show = ex; hint = v ? `<s>${esc(v)}</s>` : ''; }
    return `<span class="${cls.join(' ')} ${st}">${hint}${esc(show)}</span>`;
  };
  const rowsHtml = m.rows.map((r) => (r.rule ? '<div class="rule"></div>' : r.sub ? `<div class="pr sub"><i style="grid-column:${r.sub[0] + 1} / ${r.sub[1] + 2}"></i></div>` : `<div class="pr ${r.carry ? 'cr' : ''}">${r.cells.map(cellHtml).join('')}</div>`)).join('');
  return `<div class="pg ${m.div ? 'dv' : ''}" style="--n:${m.cols}">${rowsHtml}</div>`;
}

export function readVals(root) { const o = {}; root.querySelectorAll('input.in[data-id]').forEach((i) => { o[i.dataset.id] = i.value.trim(); if (i.closest('.rc.st')) o[i.dataset.id + '~'] = '1'; }); return o; }

/* Réponse saisie : « 4083936 » ou, pour une division à reste, « 124;1 » */
export function answerFrom(m, vals) {
  const join = (ids) => ids.map((id) => (vals[id] || '')).join('');
  if (m.div) { const q = join(m.ans.q); return m.hasRest ? `${q};${join(m.ans.r)}` : q; }
  return join(m.ans.res);
}
export const complete = (m, vals) => {
  const need = []; m.rows.forEach((r) => (r.cells || []).forEach((c) => { if (c.t === 'in' && !c.opt && !c.lead) need.push(c.id); }));
  return need.every((id) => String(vals[id] ?? '').trim() !== '');
};
