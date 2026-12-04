// Documents importés (PDF) : gardés en privé sur l'appareil (IndexedDB), jamais envoyés en ligne
const DB = 'mc_docs', ST = 'files';
function open() {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(ST, { keyPath: 'id' });
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(ST, mode); const r = fn(t.objectStore(ST)); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); });
};
export const listDocs = async (owner) => ((await tx('readonly', (s) => s.getAll())) || []).filter((d) => d.owner === owner).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'fr'));
export const putDoc = (d) => tx('readwrite', (s) => s.put(d));
export const getDoc = async (id) => tx('readonly', (s) => s.get(id));
export const delDoc = (id) => tx('readwrite', (s) => s.delete(id));

// Reconnaît les fichiers « Maths chaque jour compte » d'après leur nom
export function describeFile(name) {
  const base = name.replace(/\.pdf$/i, '').replace(/^[0-9a-f]{8}-/i, '');
  const k = base.toLowerCase();
  let m;
  if (k.includes('leconslivret')) return { title: 'Livret de leçons', order: 1 };
  if ((m = k.match(/leconsp(\d)/))) return { title: `Leçons – période ${m[1]}`, order: 1 + Number(m[1]) / 10 };
  if (k.includes('devoirscahier')) return { title: 'Devoirs – cahier', order: 3 };
  if (k.includes('devoirsfichier')) return { title: 'Devoirs – fichier', order: 3.1 };
  if (k.includes('ardoise')) return { title: 'Fiches photocopiables – ardoise', order: 4 };
  if (k.includes('photocopiablescahier')) return { title: 'Fiches photocopiables – cahier', order: 4.1 };
  if (k.includes('photocopiablesfichier')) return { title: 'Fiches photocopiables – fichier', order: 4.2 };
  return { title: base.replace(/[_-]+/g, ' '), order: 9 };
}
