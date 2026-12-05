// Nettoyage du texte tiré d'un PDF ou d'une photo : pieds de page, droits d'auteur, traits « = = = », bribes de figures.
const VOW = /[aeiouyàâäéèêëîïôöùûüœ]/i;
const SHORT = new Set('le la les un une de du des en et ou on il se ce au ne ni si sa ses son ma mes mon ta tu te me je à y a l d n s c qu par sur pas que qui est ont va vu eu lu ça là où aux ils nos vos'.split(' '));
const UNITS = new Set('cm mm km kg g l dl cl ml m min h s ct cts dm hm mg t'.split(' '));
export const junkLine = (l) => {
  if (!/[\p{L}\p{N}]{2}/u.test(l)) return true; // « = = = = », « + + + », ✂
  if (/©|stock\.adobe|www\.|https?:|fichier\s*[•·]|séance\s*\d+\s*;/i.test(l)) return true;
  const w = l.replace(/^#+\s*/, '').split(/\s+/);
  if (w.length === 1 && /^\p{L}{1,2}$/u.test(w[0]) && !UNITS.has(w[0].toLowerCase())) return true;
  if (w.filter((x) => /^[=_~|<>.·•-]+$/.test(x)).length / w.length > 0.4) return true;
  if (w.length <= 3 && !/\d/.test(l) && w.some((x) => (/^\p{Ll}{3,}$/u.test(x) && !VOW.test(x)) || (/^\p{Ll}{1,2}$/u.test(x) && !SHORT.has(x) && !UNITS.has(x)))) return true; // « à cna », « pa cœ »
  if (w.length <= 3 && !/\d/.test(l) && !w.some((x) => x.replace(/[^\p{L}]/gu, '').length >= 4) && !/[.!?:]$/.test(l)) return true; // bribes de trois lettres sans suite
  if (w.some((x) => /^(cn|tn|dn|bn|fn|zn|xn)/i.test(x))) return true;
  return false;
};
export const cleanText = (text) => String(text || '').split('\n').filter((l) => !l.trim() || !junkLine(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
