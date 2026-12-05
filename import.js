// Lecture de n'importe quel contenu (texte, PDF, photo) et mise en forme propre.
// Outils gratuits chargés à la demande : pdf.js (lecture des PDF) et Tesseract (lecture du texte des photos).
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
import { junkLine, cleanText } from './clean.js';
export { cleanText };
const MAX_PAGES = 30;

let pdfLib = null, tessWorker = null;
async function loadPdf() {
  if (pdfLib) return pdfLib;
  globalThis.pdfjsWorker = await import(PDFJS + 'pdf.worker.min.mjs');
  pdfLib = await import(PDFJS + 'pdf.min.mjs');
  return pdfLib;
}
async function loadOcr(log) {
  if (!globalThis.Tesseract) {
    await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = TESS; s.onload = ok; s.onerror = () => ko(new Error('Lecture des photos indisponible (connexion nécessaire).')); document.head.appendChild(s); });
  }
  if (!tessWorker) {
    tessWorker = await globalThis.Tesseract.createWorker('fra', 1, { logger: (m) => { if (m.status === 'recognizing text') log?.(Math.round(m.progress * 100)); } });
    try { await tessWorker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' }); } catch { /* réglage facultatif */ }
  }
  return tessWorker;
}
// Préparation de l'image pour la lecture : agrandie si petite (captures de téléphone), en niveaux de gris, contraste étiré
function enhance(src) {
  const k = src.width < 1600 ? Math.min(2.5, 2400 / src.width) : 1;
  const c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  const im = g.getImageData(0, 0, c.width, c.height); const d = im.data; const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0; d[i] = d[i + 1] = d[i + 2] = y; hist[y]++; }
  const tot = c.width * c.height; let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > tot * 0.01) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > tot * 0.01) { hi = v; break; } }
  const span = Math.max(40, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const y = Math.max(0, Math.min(255, ((d[i] - lo) * 255 / span) | 0)); d[i] = d[i + 1] = d[i + 2] = y; }
  g.putImageData(im, 0, 0); return c;
}
async function ocr(canvas, log, raw = false) { const w = await loadOcr(log); const t = (await w.recognize(enhance(canvas))).data.text || ''; return raw ? t : clean(t); }

/* Nettoyage du texte lu sur une photo ou une capture d'écran : barres du téléphone, lignes parasites, codes mal lus */
const NAVW = /^(accueil|messagerie|cahier|de|textes|mes|applis|menu)$/i;
export function denoise(text) {
  const out = [];
  for (const l of String(text || '').split('\n')) {
    const t = l.trim(); if (!t) { out.push(''); continue; }
    const words = t.split(/\s+/); const letters = (t.match(/\p{L}/gu) || []).length;
    if (/^(\d{1,2}\s?[:h]\s?\d{2}|\d{1,3}\s?%|[45]g|lte|wi-?fi)$/i.test(t)) continue;
    if (words.length >= 2 && words.filter((w) => NAVW.test(w)).length >= Math.min(words.length, 3)) continue;
    if (words.every((w) => /^(CP|CE|CM)\s?[0-9lI7]?$/i.test(w)) && words.length <= 4) continue;
    if (/^[<‹←>\s]*cahier de textes\s*$/i.test(t) || /^[\W_]*devoir fait\s*$/i.test(t) || /^pour\s+(lun|mar|mer|jeu|ven|sam|dim)/i.test(t)) continue;
    if (letters < Math.max(2, t.length * 0.45) && !/^\d+\s*[.)]/.test(t) && !/\d\s*[x×+−÷*:]\s*\d/.test(t)) continue;
    out.push(t);
  }
  return out.join('\n');
}
// Corrige les confusions fréquentes dans les codes « VOC4 » (A lu à la place de 4, minuscules…) et écrit les multiplications proprement
export function fixCodes(text) {
  const prefixes = new Set(); String(text).replace(/\b([A-Za-z]{2,5})\d\b/g, (m, p) => { if ((p.match(/[A-Z]/g) || []).length >= 2) prefixes.add(p.toUpperCase()); return m; });
  const L2D = { A: '4', S: '5', O: '0', I: '1', B: '8', G: '6', Z: '2', T: '7', l: '1' };
  return String(text).replace(/\b([A-Za-z]{2,5})([0-9A-Za-z])\b/g, (m, p, d) => {
    const up = p.toUpperCase(); if (!prefixes.has(up)) return m;
    if (/\d/.test(d)) return up + d;
    return L2D[d] && /^[A-Z]$/.test(d) || d === 'l' ? up + L2D[d] : m;
  }).replace(/(\d)\s*[x×]\s*(\d)/g, '$1 × $2');
}
// Préfixes de codes d'exercices connus : « CALCS » → CALC5, « VOCA » → VOC4
const CODEP = 'CALC|VOC|DICT|GRAM|CONJ|ORTH|LECT|PROB|GEOM|MESU|POES|NUM|FRAC';
const fixKnown = (t) => String(t).replace(new RegExp(`\\b(${CODEP})([SAOIBGZTl])\\b`, 'g'), (m, p, d) => p + ({ S: '5', A: '4', O: '0', I: '1', B: '8', G: '6', Z: '2', T: '7', l: '1' })[d]);
export const clean = (t) => fixKnown(fixCodes(denoise(t)));

/* Repérages utiles : « Pour lun. 7 déc. », matière, type de document */
const MOIS = { janv: 1, janvier: 1, fevr: 2, fevrier: 2, mars: 3, avr: 4, avril: 4, mai: 5, juin: 6, juil: 7, juillet: 7, aout: 8, sept: 9, septembre: 9, oct: 10, octobre: 10, nov: 11, novembre: 11, dec: 12, decembre: 12 };
const nf = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function findPour(raw, loose = false) {
  const m = nf(raw).match(new RegExp(`${loose ? '(?:pour\\s+)?' : 'pour\\s+'}(?:le\\s+)?(?:lun|mar|mer|jeu|ven|sam|dim)[a-z]*\\.?\\s+(\\d{1,2})\\s+([a-z]+)`));
  if (!m || !MOIS[m[2]]) return '';
  const now = new Date(); let y = now.getFullYear(); const d = new Date(y, MOIS[m[2]] - 1, Number(m[1]));
  if (d < new Date(now.getTime() - 120 * 864e5)) y += 1;
  return `${y}-${String(MOIS[m[2]]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
}
const MATS = [['maths', /calc|math|probl[eè]me|g[eé]om[eé]trie|multiplic|division|addition|soustract|fraction|nombre/], ['francais', /fran[cç]ais|dict[eé]e|conjug|vocab|voc\d|grammaire|orthograph|lecture|poésie|poesie|r[eé]daction/],
  ['histoire', /histoire/], ['geographie', /g[eé]o(graphie)?\b/], ['sciences', /science|technolog/], ['anglais', /anglais|english/], ['emc', /\bemc\b|morale|civique/]];
export function analyse(raw, fileName = '') {
  const t = nf(raw); const pour = findPour(raw);
  const score = MATS.map(([id, re]) => [id, (t.match(new RegExp(re.source, 'g')) || []).length]).sort((a, b) => b[1] - a[1]);
  const generic = /^(img|image|screenshot|capture|photo|pxl|dsc|scan|signal|whatsapp|\d{4,})/i.test(String(fileName).replace(/^[0-9a-f]{8}-/i, ''));
  return { pour, kind: pour || /cahier de textes/.test(t) ? 'devoir' : '', matiere: score[0][1] ? score[0][0] : '', genericName: generic };
}

/* Niveaux écrits en tête d'un cahier de textes (« CM1 CM2 », parfois lus « CMI » ou « CM7 ») */
export function levelsFrom(raw) {
  const out = new Set(); const TOK = /(CP|CE|CM)\s?([0-9lI7|!]?)/gi;
  for (const l of String(raw || '').split('\n')) {
    const line = l.replace(/^#+\s*/, '').trim(); if (!line || line.length > 24) continue;
    const toks = [...line.matchAll(TOK)]; if (!toks.length || line.replace(TOK, '').replace(/[\s,;/&+.-]|et/gi, '')) continue;
    for (const m of toks) { const c = m[1].toUpperCase(); out.add(c === 'CP' ? 'CP' : c + (m[2] === '2' ? '2' : '1')); }
  }
  return [...out];
}
/* Retire du texte la ligne qui ne contient que les niveaux (« ## CM1 CM2 ») */
export const stripLevels = (text) => String(text || '').split('\n').filter((l) => !levelsFrom(l).length).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/* La date « Pour lun. 7 déc. » est écrite en blanc sur une pastille de couleur : la lecture normale la manque.
   On repère la pastille (zone colorée pleine et allongée), on la rend en noir sur blanc, puis on la lit seule. */
async function badgeText(src, log) {
  const k = Math.min(1, 360 / src.width); const sw = Math.round(src.width * k); const sh = Math.round(src.height * k);
  const sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; const sg = sm.getContext('2d', { willReadFrequently: true }); sg.drawImage(src, 0, 0, sw, sh);
  const d = sg.getImageData(0, 0, sw, sh).data; const sat = new Uint8Array(sw * sh);
  const colored = (r, g, b) => { const mx = Math.max(r, g, b); return mx > 110 && (mx - Math.min(r, g, b)) / mx > 0.55; };
  for (let i = 0; i < sw * sh; i++) sat[i] = colored(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) ? 1 : 0;
  for (let y = 0; y < sh; y++) { let n = 0; for (let x = 0; x < sw; x++) n += sat[y * sw + x]; if (n > sw * 0.8) for (let x = 0; x < sw; x++) sat[y * sw + x] = 0; } // barre de titre
  const seen = new Uint8Array(sw * sh); let best = null;
  for (let i0 = 0; i0 < sw * sh; i0++) {
    if (!sat[i0] || seen[i0]) continue;
    const st = [i0]; seen[i0] = 1; let area = 0, x0 = sw, x1 = 0, y0 = sh, y1 = 0;
    while (st.length) {
      const i = st.pop(); const x = i % sw, y = (i / sw) | 0; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - sw, i + sw]) if (j >= 0 && j < sw * sh && sat[j] && !seen[j] && Math.abs((j % sw) - x) <= 1) { seen[j] = 1; st.push(j); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; const fill = area / (bw * bh); const ratio = bw / bh;
    if (area >= 60 && bh >= 8 && fill > 0.4 && ratio > 1.8 && ratio < 10 && (!best || area > best.area)) best = { area, x0, x1, y0, y1 };
  }
  if (!best) return '';
  const pad = 2; const X0 = Math.max(0, Math.floor(best.x0 / k) - pad), Y0 = Math.max(0, Math.floor(best.y0 / k) - pad);
  const W = Math.min(src.width - X0, Math.ceil((best.x1 - best.x0 + 1) / k) + pad * 2), H = Math.min(src.height - Y0, Math.ceil((best.y1 - best.y0 + 1) / k) + pad * 2);
  const c = document.createElement('canvas'); c.width = W * 3; c.height = H * 3; const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(src, X0, Y0, W, H, 0, 0, W * 3, H * 3);
  const im = g.getImageData(0, 0, c.width, c.height); const px = im.data; const lums = [];
  for (let i = 0; i < px.length; i += 4) if (colored(px[i], px[i + 1], px[i + 2])) lums.push((px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0);
  if (!lums.length) return '';
  lums.sort((a, b) => a - b); const pill = lums[lums.length >> 1]; const cut = (pill + 255) / 2;
  for (let i = 0; i < px.length; i += 4) { const y = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; const v = y > cut ? 0 : 255; px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255; }
  g.putImageData(im, 0, 0);
  const w = await loadOcr(log);
  try { await w.setParameters({ tessedit_pageseg_mode: '7' }); const t = (await w.recognize(c)).data.text || ''; return t.trim(); }
  finally { try { await w.setParameters({ tessedit_pageseg_mode: '3' }); } catch { /* sans gravité */ } }
}

function toCanvas(src, maxW) {
  const w0 = src.width || src.videoWidth, h0 = src.height || src.videoHeight; const k = Math.min(1, maxW / w0);
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const thumb = (cv, w = 900, q = 0.6) => toCanvas(cv, w).toDataURL('image/jpeg', q);

function linesFrom(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = Math.round(it.transform[5] / 3); let r = rows.find((q) => Math.abs(q.y - y) <= 1);
    if (!r) { r = { y, parts: [] }; rows.push(r); }
    r.parts.push({ x: it.transform[4], s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/* Remet le texte en forme : mots coupés recollés, paragraphes reconstitués, titres et listes repérés */
export function tidy(raw) {
  const t = String(raw || '').replace(/\r/g, '').replace(/[  ]/g, ' ').replace(/[ \t]+/g, ' ').replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2');
  const out = []; let cur = '';
  const flush = () => { if (cur) { out.push(cur); cur = ''; } };
  const isItem = (l) => /^(\d+\s*[.)]|[-•*–]\s|[A-Za-z]\s*[.)]\s|ex(ercice)?s?\s*\d)/i.test(l);
  const isHead = (l) => { const L = l.replace(/[^\p{L}]/gu, ''); return L.length >= 3 && l.length <= 70 && L === L.toUpperCase() && !/[.!?]$/.test(l); };
  for (let l of t.split('\n').map((x) => x.trim())) {
    if (l && junkLine(l)) continue;
    if (!l) { flush(); if (out.length && out.at(-1) !== '') out.push(''); continue; }
    if (isHead(l)) { flush(); if (out.length && out.at(-1) !== '') out.push(''); out.push('## ' + l); continue; }
    if (isItem(l)) { flush(); cur = l; continue; }
    if (cur && !/[.!?:;»)]$/.test(cur) && /^\p{Ll}/u.test(l)) cur += ' ' + l; else { flush(); cur = l; }
  }
  flush();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* Lecture « intelligente » par Gemini (Firebase AI Logic, offre gratuite) : une photo ou capture d'écran → texte fidèle + date, matière, type.
   Chargée à la demande, avec sa propre copie de Firebase (version récente) pour ne pas toucher à la connexion. En cas d'échec, l'appli retombe sur la lecture locale. */
const GEM_V = '13.4.0'; const GEM_MODEL = 'gemini-3.8-flash';
let gemP = null;
function gemModel() {
  if (!gemP) gemP = (async () => {
    const base = `https://www.gstatic.com/firebasejs/${GEM_V}/`;
    const [A, AI, cfg] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-ai.js'), import('./firebase-config.js')]);
    if (!cfg.configured) throw new Error('mode-test');
    const app = A.initializeApp(cfg.CFG, 'gemini');
    const ai = AI.getAI(app, { backend: new AI.GoogleAIBackend() });
    return AI.getGenerativeModel(ai, { model: GEM_MODEL, generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } });
  })().catch((e) => { gemP = null; throw e; });
  return gemP;
}
const b64 = (blob) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(blob); });
const toJpeg = (cv) => new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.88));
export const isPdf = (f) => /pdf$/i.test(f.type || '') || /\.pdf$/i.test(f.name || '');
export const canAi = (files) => files.length > 0 && files.length <= 8 && files.every((f) => isPdf(f) || /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|heic)$/i.test(f.name || ''));
/* Un PDF devient une suite de photos de pages que Gemini sait lire, figures et tableaux compris */
export async function pdfToImages(file, { onStep, max = 18 } = {}) {
  const lib = await loadPdf(); const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise; const n = Math.min(pdf.numPages, max); const images = [];
  for (let i = 1; i <= n; i++) {
    onStep?.(`Page ${i} sur ${n}…`); const pg = await pdf.getPage(i); const vp = pg.getViewport({ scale: 1.5 });
    const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.82)); images.push(new File([blob], `${(file.name || 'page').replace(/\.pdf$/i, '')}-${i}.jpg`, { type: 'image/jpeg' }));
  }
  return { images, total: pdf.numPages };
}
export async function aiReadAll(files, subjects, opts = {}) {
  if (files.length <= 6) return aiRead(files, subjects, opts);
  const parts = [];
  for (let i = 0; i < files.length; i += 6) parts.push(await aiRead(files.slice(i, i + 6), subjects, { ...opts, onStep: (m) => opts.onStep?.(`Pages ${i + 1} à ${Math.min(i + 6, files.length)} : ${m}`) }));
  return { ...parts[0], text: parts.map((p) => p.text).join('\n\n'), pages: parts.flatMap((p) => p.pages), niveaux: [...new Set(parts.flatMap((p) => p.niveaux))], pour: parts.find((p) => p.pour)?.pour || '', pourTexte: parts.find((p) => p.pourTexte)?.pourTexte || '' };
}
export async function aiRead(files, subjects, { onStep, blank } = {}) {
  onStep?.('Lecture avancée de l’image…');
  const model = await gemModel(); const pages = []; const parts = [];
  for (const f of files) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); const cv = toCanvas(bmp, 2000);
    pages.push(thumb(cv)); parts.push({ inlineData: { data: await b64(await toJpeg(cv)), mimeType: 'image/jpeg' } });
  }
  const today = new Date().toISOString().slice(0, 10);
  const prompt = `Tu lis une photo ou une capture d'écran d'un document scolaire français d'école primaire (cahier de textes numérique, cahier, leçon, fiche d'exercices). Date du jour : ${today}. Plusieurs images = un seul document, dans l'ordre.
Réponds uniquement par un objet JSON : {"titre": string, "type": "devoir"|"lecon"|"exercices"|"eval", "matiere": un parmi ${JSON.stringify(subjects)} ou "", "niveaux": tableau parmi ["CP","CE1","CE2","CM1","CM2"], "pour_texte": string, "pour": "AAAA-MM-JJ" ou "", "texte": string}.
- "pour_texte" : recopie exactement la date d'échéance, souvent dans un badge coloré (vert) en haut de l'écran, au-dessus du titre, sous la forme « Pour lun. 7 déc. ». Cherche-la partout, même en texte blanc sur fond coloré ou près d'une illustration. Vide seulement si elle n'existe vraiment pas.
- "niveaux" : les niveaux écrits en en-tête (par exemple « CM1 CM2 » donne ["CM1","CM2"]). Ils ne doivent jamais servir de titre.
- "texte" : recopie fidèle et complète du contenu scolaire, ligne par ligne, avec l'orthographe exacte, les nombres et les codes tels qu'écrits (par exemple VOC4, CALC5), les signes × ÷ + −. Garde une ligne par consigne, regroupée sous le nom de la matière quand elle est indiquée.
- Pour une fiche d'exercices de manuel : une ligne par exercice, avec le calcul ou la consigne complète (par exemple « 6 + 4 = …… »), les titres de séances ou de parties seuls sur leur ligne. Ignore les pieds de page, droits d'auteur (©), numéros de séance ou de page, ciseaux et autres décorations.
- N'écris pas les éléments d'interface : heure, batterie, réseau, menus, boutons, flèches, « Devoir fait », « Cahier de textes », logos, noms de l'application.
- Si le document indique « Pour lun. 7 déc. » (ou une date semblable), mets cette date dans "pour" (l'année est celle qui rapproche le plus de la date du jour) et un titre du type « Devoirs du lundi 7 décembre ».
${blank ? '- Ce document est une évaluation déjà remplie par un enfant : recopie seulement ce qui est imprimé (consignes, énoncés, phrases à compléter). Ignore toute écriture à la main : réponses, ratures, corrections, notes, appréciations. À la place de chaque réponse, écris « …… ». Mets "type" à "eval".\n' : ''}- Si un mot ou un nombre est illisible, écris [illisible] ; ne devine jamais.`;
  onStep?.('Gemini lit le document…');
  const res = await model.generateContent([prompt, ...parts]);
  let raw = res.response.text().trim().replace(/^```(?:json)?|```$/g, '').trim(); let j;
  try { j = JSON.parse(raw); } catch { const m = raw.match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : null; }
  if (!j || typeof j.texte !== 'string' || j.texte.trim().length < 5) throw new Error('réponse vide');
  const ok = (k) => ['devoir', 'lecon', 'exercices', 'eval'].includes(k) ? k : '';
  return { text: j.texte.replace(/\r/g, '').trim(), pages, titre: String(j.titre || '').slice(0, 100), kind: ok(j.type), matiere: subjects.includes(j.matiere) ? j.matiere : '', pour: /^\d{4}-\d{2}-\d{2}$/.test(j.pour || '') ? j.pour : '', pourTexte: String(j.pour_texte || '').slice(0, 60), niveaux: Array.isArray(j.niveaux) ? j.niveaux.filter((n) => ['CP', 'CE1', 'CE2', 'CM1', 'CM2'].includes(n)) : [], model, parts };
}

// Deuxième chance : une question ciblée sur la date quand la première lecture ne l'a pas trouvée
export async function aiDate(ai) {
  const res = await ai.model.generateContent(['Sur cette image d\'un cahier de textes, quelle est la date indiquée après le mot « Pour » (par exemple « Pour lun. 7 déc. ») ? Réponds uniquement par {"pour_texte": string}, vide si tu ne la vois pas.', ...ai.parts]);
  const raw = res.response.text(); const m = raw.match(/\{[\s\S]*\}/); if (!m) return '';
  try { return String(JSON.parse(m[0]).pour_texte || ''); } catch { return ''; }
}

/* Lit une sélection de fichiers et renvoie { text, pages: [aperçus], notes } — plusieurs fichiers = un seul contenu */
export async function readFiles(files, { onStep, onPct } = {}) {
  const parts = []; const pages = []; const notes = []; let levels = []; let pourText = '';
  for (const f of files) {
    const name = f.name || 'fichier'; const type = f.type || '';
    onStep?.(`Lecture de ${name}…`);
    if (/^text\//.test(type) || /\.(txt|md)$/i.test(name)) { parts.push(await f.text()); continue; }
    if (/^image\//.test(type) || /\.(jpe?g|png|webp|heic)$/i.test(name)) {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const big = toCanvas(bmp, 2000); pages.push(thumb(big));
      onStep?.('Lecture du texte de la photo…');
      try {
        const raw = await ocr(big, onPct, true); levels = [...new Set([...levels, ...levelsFrom(raw)])];
        parts.push(clean(raw));
        if (!findPour(raw) && !pourText) { onStep?.('Recherche de la date…'); try { pourText = await badgeText(big, onPct); } catch { /* facultatif */ } }
      } catch (e) { notes.push(e.message); }
      continue;
    }
    if (/pdf$/i.test(type) || /\.pdf$/i.test(name)) {
      let pdf;
      try { const lib = await loadPdf(); pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise; }
      catch { notes.push('Lecture des PDF indisponible (connexion nécessaire).'); continue; }
      const n = Math.min(pdf.numPages, MAX_PAGES);
      if (pdf.numPages > n) notes.push(`Seules les ${MAX_PAGES} premières pages de ${name} ont été lues.`);
      for (let i = 1; i <= n; i++) {
        onStep?.(`Page ${i} sur ${n}…`); onPct?.(Math.round((i / n) * 100));
        const pg = await pdf.getPage(i); let text = linesFrom((await pg.getTextContent()).items);
        const vp = pg.getViewport({ scale: 1.6 }); const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
        await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        if (pages.length < 12) pages.push(thumb(cv));
        if (text.replace(/\s/g, '').length < 40) { onStep?.(`Lecture de la page ${i} (image)…`); try { text = await ocr(cv); } catch (e) { notes.push(e.message); } }
        parts.push(text);
      }
      continue;
    }
    notes.push(`Format non pris en charge : ${name}`);
  }
  return { text: tidy(parts.join('\n\n')), pages, notes: [...new Set(notes)], levels, pourText };
}

/* Affichage : texte mis en forme -> HTML sûr */
export function textToHtml(text, esc) {
  return cleanText(text).split('\n').map((l) => {
    if (!l.trim()) return '<div class="gap"></div>';
    if (l.startsWith('## ')) return `<h4>${esc(l.slice(3))}</h4>`;
    return `<p>${esc(l)}</p>`;
  }).join('');
}
