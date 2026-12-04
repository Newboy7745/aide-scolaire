// Lecture de n'importe quel contenu (texte, PDF, photo) et mise en forme propre.
// Outils gratuits chargés à la demande : pdf.js (lecture des PDF) et Tesseract (lecture du texte des photos).
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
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
  if (!tessWorker) tessWorker = await globalThis.Tesseract.createWorker('fra', 1, { logger: (m) => { if (m.status === 'recognizing text') log?.(Math.round(m.progress * 100)); } });
  return tessWorker;
}
async function ocr(canvas, log) { const w = await loadOcr(log); return (await w.recognize(canvas)).data.text || ''; }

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
    if (!l) { flush(); if (out.length && out.at(-1) !== '') out.push(''); continue; }
    if (isHead(l)) { flush(); if (out.length && out.at(-1) !== '') out.push(''); out.push('## ' + l); continue; }
    if (isItem(l)) { flush(); cur = l; continue; }
    if (cur && !/[.!?:;»)]$/.test(cur) && /^\p{Ll}/u.test(l)) cur += ' ' + l; else { flush(); cur = l; }
  }
  flush();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* Lit une sélection de fichiers et renvoie { text, pages: [aperçus], notes } — plusieurs fichiers = un seul contenu */
export async function readFiles(files, { onStep, onPct } = {}) {
  const parts = []; const pages = []; const notes = [];
  for (const f of files) {
    const name = f.name || 'fichier'; const type = f.type || '';
    onStep?.(`Lecture de ${name}…`);
    if (/^text\//.test(type) || /\.(txt|md)$/i.test(name)) { parts.push(await f.text()); continue; }
    if (/^image\//.test(type) || /\.(jpe?g|png|webp|heic)$/i.test(name)) {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const big = toCanvas(bmp, 2000); pages.push(thumb(big));
      onStep?.('Lecture du texte de la photo…');
      try { parts.push(await ocr(big, onPct)); } catch (e) { notes.push(e.message); }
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
  return { text: tidy(parts.join('\n\n')), pages, notes: [...new Set(notes)] };
}

/* Affichage : texte mis en forme -> HTML sûr */
export function textToHtml(text, esc) {
  return String(text || '').split('\n').map((l) => {
    if (!l.trim()) return '<div class="gap"></div>';
    if (l.startsWith('## ')) return `<h4>${esc(l.slice(3))}</h4>`;
    return `<p>${esc(l)}</p>`;
  }).join('');
}
