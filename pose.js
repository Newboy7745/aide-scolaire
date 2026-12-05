// Opérations posées « comme à la main » : addition, soustraction, multiplication, division.
// Le modèle décrit une grille de cases (chiffres fixes ou cases à remplir) ; l'affichage, la correction et la lecture de la réponse en découlent.

const SP = '[\\s\\u00a0\\u202f]';
const NUM = `(\\d[\\d\\u00a0\\u202f ]*)`;
const OPS = { '+': '+', '−': '−', '-': '−', '–': '−', '×': '×', x: '×', '*': '×', '÷': '÷', ':': '÷', '/': '÷' };

/* « 8 956 × 456 = ? » → { op, x, y } (sinon null) */
export function parseOp(q) {
  const m = String(q || '').match(new RegExp(`^${SP}*${NUM}${SP}*([+−\\-–×x*÷:/])${SP}*${NUM}${SP}*=${SP}*\\?${SP}*$`));
  if (!m) return null;
  const x = Number(m[1].replace(/[\s  ]/g, '')); const y = Number(m[3].replace(/[\s  ]/g, '')); const op = OPS[m[2]];
  if (!Number.isFinite(x) || !Number.isFinite(y) || !op) return null;
  if (op === '−' && y > x) return null;
  if (op === '÷' && (y === 0 || x < y || x % y !== 0)) return null;
  if (String(x).length > 7 || String(y).length > 6) return null;
  return { op, x, y };
}
// Faut-il proposer la pose ? (inutile pour 7 + 8 ou 6 × 7)
export const poseUseful = ({ op, x, y }) => (op === '+' || op === '−') ? x >= 10 && y >= 10 : Math.max(x, y) >= 10 && (op === '÷' || (x >= 10 || y >= 10));

const digits = (n) => String(n).split('');
let SEQ;
const cell = (o) => o;
const sp = () => ({ t: 'sp' });
const fx = (ch, extra = {}) => ({ t: 'fx', ch, ...extra });
const inp = (id, ex, extra = {}) => ({ t: 'in', id, ex, seq: extra.nos ? 0 : ++SEQ, ...extra });
const rowOf = (n) => Array.from({ length: n }, sp);
// Place des cellules alignées à droite, la dernière en colonne `end` (0 = colonne des signes)
const putRight = (row, end, cells) => { cells.forEach((c, k) => { row[end - cells.length + 1 + k] = c; }); };

export function buildModel({ op, x, y, r }) {
  SEQ = 0; const rows = []; let ans;
  if (op === '+') {
    const res = String(x + y); const W = res.length; const cols = W + 1;
    const carries = []; { let c = 0; const xs = digits(x).reverse(), ys = digits(y).reverse(); for (let i = 0; i < W; i++) { const s = (+xs[i] || 0) + (+ys[i] || 0) + c; c = s >= 10 ? 1 : 0; carries.push(c); } }
    const rc = rowOf(cols); for (let i = 0; i < W - 1; i++) rc[W - i - 1] = inp('c' + i, carries[i] ? '1' : '', { opt: true, small: true, nos: true }); // retenue de la colonne i, écrite au-dessus de la colonne i+1
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('+', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) { const col = W - i; rr[col] = inp('r' + i, res[W - 1 - i]); ids.push('r' + i); }
    rows.push({ cells: rc, carry: true }, { cells: rx }, { cells: ry }, { rule: true }, { cells: rr, result: true });
    ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  if (op === '−') {
    const res = String(x - y); const W = String(x).length; const cols = W + 1; const rs = res.padStart(W, ' ');
    const xs = digits(x).reverse(), ys = digits(y).reverse(); const ten = [], plus = []; let b = 0;
    for (let i = 0; i < W; i++) { plus.push(b); const d = (+xs[i]) - ((+ys[i] || 0) + b); if (d < 0) { ten.push(1); b = 1; } else { ten.push(0); b = 0; } }
    const rt = rowOf(cols); for (let i = 0; i < W; i++) if (ten[i]) rt[W - i] = inp('t' + i, '1', { opt: true, small: true, nos: true, tag: '+10' });
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('−', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    const rb = rowOf(cols); for (let i = 0; i < W; i++) if (plus[i]) rb[W - i] = inp('b' + i, '1', { opt: true, small: true, nos: true, tag: '+1' });
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) { rr[W - i] = inp('r' + i, rs[W - 1 - i].trim(), { lead: W - 1 - i < W - res.length }); ids.push('r' + i); }
    rows.push({ cells: rt, carry: true }, { cells: rx }, { cells: ry }, { cells: rb, carry: true }, { rule: true }, { cells: rr, result: true });
    ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  if (op === '×') {
    const res = String(x * y); const W = res.length; const xl = String(x).length; const S = Math.max(1, xl - 1); const cols = 1 + W + S;
    const ys = digits(y).reverse(); const multi = ys.length > 1;
    const side = (row, k) => { for (let j = 0; j < S; j++) row[W + 1 + j] = inp(`s${k}_${j}`, '', { opt: true, small: true, nos: true, free: true, strike: true, side: j === 0 }); };
    const rx = rowOf(cols); putRight(rx, W, digits(x).map((d) => fx(d)));
    const ry = rowOf(cols); ry[0] = fx('×', { sign: true }); putRight(ry, W, digits(y).map((d) => fx(d)));
    rows.push({ cells: rx }, { cells: ry }, { rule: true });
    if (multi) {
      // retenues de l'addition finale : juste sous le premier trait, au-dessus des colonnes à additionner
      const ra = rowOf(cols); for (let c = 0; c < W - 1; c++) ra[W - c - 1] = inp(`a${c}`, '', { opt: true, small: true, nos: true, free: true, strike: true });
      rows.push({ cells: ra, carry: true });
      ys.forEach((d, k) => {
        const p = String(x * (+d) * 10 ** k); const rp = rowOf(cols);
        const cs = []; for (let i = 0; i < p.length; i++) cs.push(inp(`p${k}_${i}`, p[p.length - 1 - i]));
        cs.reverse(); putRight(rp, W, cs); if (k === ys.length - 1) rp[0] = fx('+', { sign: true });
        side(rp, k); rows.push({ cells: rp });
      });
      rows.push({ rule: true });
    }
    const rr = rowOf(cols); const ids = [];
    for (let i = 0; i < W; i++) { rr[W - i] = inp('r' + i, res[W - 1 - i]); ids.push('r' + i); }
    if (!multi) side(rr, 0);
    rows.push({ cells: rr, result: true }); ans = { res: ids.slice().reverse() }; return { op, x, y, cols, rows, ans };
  }
  // division : dividende | diviseur, quotient dessous, produits et restes à gauche
  const xs = digits(x); const n = xs.length; let s = 0; while (s < n && Number(xs.slice(0, s + 1).join('')) < y) s++;
  const steps = []; let rem = 0;
  for (let j = s; j < n; j++) { const cur = j === s ? Number(xs.slice(0, s + 1).join('')) : rem * 10 + Number(xs[j]); const q = Math.floor(cur / y); const prod = q * y; rem = cur - prod; steps.push({ j, q, prod, rem }); }
  const RW = Math.max(String(y).length, steps.length); const bar = n + 1; const cols = 1 + n + 1 + RW;
  const r0 = rowOf(cols); xs.forEach((d, k) => { r0[1 + k] = fx(d); }); r0[bar] = { t: 'sp', bar: true }; digits(y).forEach((d, k) => { r0[bar + 1 + k] = fx(d, { under: true }); });
  for (let k = String(y).length; k < RW; k++) r0[bar + 1 + k] = { t: 'sp', under: true };
  rows.push({ cells: r0 }); const qids = []; let lastRem = [];
  const qrow = rowOf(cols); qrow[bar] = { t: 'sp', bar: true };
  const body = [];
  steps.forEach((st, k) => {
    const qc = inp(`q${k}`, String(st.q)); qrow[bar + 1 + k] = qc; qids.push(`q${k}`);
    const pr = rowOf(cols); const ps = String(st.prod); const end = st.j + 1; const pc = []; for (let i = 0; i < ps.length; i++) pc.push(inp(`m${k}_${i}`, ps[ps.length - 1 - i]));
    pc.reverse(); putRight(pr, end, pc); pr[end - ps.length] = fx('−', { sign: true });
    const rr = rowOf(cols); const rs = String(st.rem); const rc = []; for (let i = 0; i < rs.length; i++) rc.push(inp(`e${k}_${i}`, rs[rs.length - 1 - i]));
    rc.reverse(); putRight(rr, end, rc); if (st.j + 1 < n) rr[end + 1] = fx(xs[st.j + 1], { down: true });
    body.push({ cells: pr }, { cells: rr });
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
export function renderModel(m, vals = {}, mode = 'edit') {
  const cellHtml = (c) => {
    const cls = ['pc']; if (c.ln) cls.push('ln'); if (c.bar) cls.push('bar'); if (c.under) cls.push('under'); if (c.small) cls.push('sm'); if (c.sign) cls.push('sg'); if (c.down) cls.push('dn');
    if (c.t === 'sp') return `<span class="${cls.join(' ')}"></span>`;
    if (c.t === 'fx') return `<span class="${cls.join(' ')}">${esc(c.ch)}</span>`;
    const v = String(vals[c.id] ?? '').trim();
    const struck = c.strike && vals[c.id + '~'];
    if (mode === 'edit') {
      const inpH = `<input class="${cls.join(' ')} in" inputmode="numeric" maxlength="1" autocomplete="off" data-id="${c.id}" data-seq="${c.seq || 0}" aria-label="case" value="${esc(v)}">`;
      return c.strike ? `<span class="rc${c.side ? ' side' : ''}${struck ? ' st' : ''}">${inpH}<button type="button" class="xk" data-a="strike" data-id="${c.id}" tabindex="-1" aria-label="Barrer la retenue">✕</button></span>` : inpH;
    }
    const ex = c.ex ?? '';
    let st = '', show = v, hint = '';
    if (c.free) { show = v; st = struck ? 'st' : ''; }
    else if (mode === 'sol') { show = ex; st = c.opt ? 'sol' : 'ok'; }
    else if (v === '' && c.opt && !c.lead) { show = ''; st = ''; }
    else if (v === ex || (v === '' && ex === '')) { st = 'ok'; show = ex; }
    else if (v === '0' && ex === '' && c.lead) { st = 'ok'; show = '0'; }
    else { st = 'ko'; show = ex; hint = v ? `<s>${esc(v)}</s>` : ''; }
    return `<span class="${cls.join(' ')} ${st}">${hint}${esc(show)}</span>`;
  };
  const rowsHtml = m.rows.map((r) => (r.rule ? '<div class="rule"></div>' : `<div class="pr ${r.carry ? 'cr' : ''}">${r.cells.map(cellHtml).join('')}</div>`)).join('');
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
