// Deux "moteurs" avec la même interface :
//  - Firebase (Auth + Firestore, forfait gratuit Spark)
//  - Local (mode test : tout est gardé dans le navigateur, aucune connexion)
import { anneeScolaire } from './data.js';
const FB = 'https://www.gstatic.com/firebasejs/11.0.2/';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

// j***@gmail.com : permet de reconnaître une personne sans révéler son adresse
// Clé stable d'un enfant dans un groupe : prénom + initiale (ou 3 premières lettres du nom), sans accents ni espaces
// Élèves d'un groupe d'après les fiches de membres (un enfant = une entrée, même avec deux parents).
// Affichage « NOM Prénom » (nom de famille complet s'il est connu, sinon les 3 premières lettres), trié par nom puis prénom
function rosterFrom(members) {
  const m = new Map();
  members.forEach((x) => {
    if (x.role === 'teacher' || !x.childKey) return;
    const tag = String(x.label || x.childKey).replace(/^.*? de /, '').replace(/\.$/, ''); const w = tag.split(' ');
    const nom3 = w.length > 1 ? w.pop() : ''; const prenom = w.join(' ');
    const cur = m.get(x.childKey) || { key: x.childKey, prenom, nom: nom3, full: false };
    if (x.fullName) { cur.nom = x.fullName; cur.full = true; }
    m.set(x.childKey, cur);
  });
  return [...m.values()].map((k) => ({ ...k, name: `${k.full ? k.nom.toUpperCase() : (k.nom ? k.nom + '.' : '')} ${k.prenom}`.trim() }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }) || a.prenom.localeCompare(b.prenom, 'fr', { sensitivity: 'base' }));
}
export function kidKey(prenom, initiale) {
  const n = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${n(prenom)}-${n(initiale)}`;
}

export function maskEmail(email) {
  if (!email || !email.includes('@')) return '';
  const [u, d] = email.split('@');
  return `${u.slice(0, 1)}***@${d}`;
}

export async function createBackend(cfg, configured) {
  return configured ? firebaseBackend(cfg) : localBackend();
}

/* ---------------------------------------------------------------- Firebase */
async function firebaseBackend(cfg) {
  const [appM, authM, fs] = await Promise.all([
    import(FB + 'firebase-app.js'),
    import(FB + 'firebase-auth.js'),
    import(FB + 'firebase-firestore.js'),
  ]);
  const app = appM.initializeApp(cfg);
  const auth = authM.getAuth(app);
  auth.languageCode = 'fr';
  const db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  const uid = () => auth.currentUser.uid;
  const childrenCol = () => fs.collection(db, 'users', uid(), 'children');
  const toUser = (u) => (u ? { uid: u.uid, email: u.email, name: u.displayName, verified: !!u.emailVerified } : null);
  const gdoc = (gid, ...rest) => fs.doc(db, 'classGroups', gid, ...rest);

  return {
    mode: 'firebase',
    onAuth(cb) { authM.onAuthStateChanged(auth, (u) => cb(toUser(u))); },
    async loginGoogle() {
      const p = new authM.GoogleAuthProvider();
      try {
        await authM.signInWithPopup(auth, p);
      } catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
          await authM.signInWithRedirect(auth, p);
        } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
          throw e;
        }
      }
    },
    // Un seul écran : connexion, et création si l'adresse est nouvelle (avec confirmation du mot de passe)
    async loginEmail(email, pw, pw2) {
      try {
        await authM.signInWithEmailAndPassword(auth, email, pw);
        return 'ok';
      } catch (e) {
        const notFound = ['auth/user-not-found', 'auth/invalid-credential', 'auth/invalid-login-credentials'];
        if (!notFound.includes(e.code)) throw e;
        if (!pw2) return 'confirm';
        if (pw !== pw2) throw Object.assign(new Error('Les deux mots de passe sont différents.'), { code: 'app/mismatch' });
        try {
          await authM.createUserWithEmailAndPassword(auth, email, pw);
          return 'created';
        } catch (e2) {
          if (e2.code === 'auth/email-already-in-use') {
            throw Object.assign(new Error('Mot de passe incorrect pour cette adresse.'), { code: 'app/wrongpw' });
          }
          throw e2;
        }
      }
    },
    resetPassword: (email) => authM.sendPasswordResetEmail(auth, email),
    sendVerification: () => authM.sendEmailVerification(auth.currentUser),
    async refreshUser() {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true); // met à jour le jeton (règles de sécurité)
      return toUser(auth.currentUser);
    },
    logout: () => authM.signOut(auth),

    /* profil du parent */
    async getProfile() {
      const s = await fs.getDoc(fs.doc(db, 'users', uid()));
      return s.exists() ? s.data() : {};
    },
    saveProfile: (p) => fs.setDoc(fs.doc(db, 'users', uid()), p, { merge: true }),

    /* enfants (privés) */
    async listChildren() {
      const snap = await fs.getDocs(childrenCol());
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    },
    async saveChild(c) {
      const ref = c.id ? fs.doc(db, 'users', uid(), 'children', c.id) : fs.doc(childrenCol());
      const { id, ...data } = c;
      if (!data.createdAt) data.createdAt = Date.now();
      await fs.setDoc(ref, data);
      return { id: ref.id, ...data };
    },
    deleteChild: (id) => fs.deleteDoc(fs.doc(db, 'users', uid(), 'children', id)),

    /* groupes de classe */
    // Annuaire des enseignants : partagé entre tous les parents (nom et niveaux de la classe, rien sur les enfants)
    async listTeachers() {
      const snap = await fs.getDocs(fs.collection(db, 'teachers'));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom, 'fr'));
    },
    // Enregistre un enseignant, ou ajoute des niveaux à sa classe s'il existe déjà (jamais de doublon)
    async registerTeacher({ genre, nom, prenom, niveaux, mine }) {
      const ref = fs.doc(db, 'teachers', kidKey(nom, prenom));
      const ex = await fs.getDoc(ref);
      if (!ex.exists()) {
        const t = { genre, nom, prenom, niveaux, createdBy: uid(), createdAt: Date.now(), ...(mine ? { teacherUid: uid() } : {}) };
        await fs.setDoc(ref, t);
        return { id: ref.id, ...t };
      }
      const old = ex.data();
      const union = [...new Set([...(old.niveaux || []), ...niveaux])];
      const patch = {};
      if (union.length !== (old.niveaux || []).length) patch.niveaux = union;
      if (mine && !old.teacherUid) patch.teacherUid = uid();
      if (Object.keys(patch).length) await fs.updateDoc(ref, patch);
      return { id: ref.id, ...old, ...patch, niveaux: union };
    },
    // Rôle direction : reconnu par les règles Firestore (liste d'adresses dans config/roles), rien d'écrit dans le code
    async isDirection() {
      try { await fs.getDoc(fs.doc(db, 'config', 'roles')); return true; } catch { return false; }
    },
    // L'enseignant ouvre (ou rejoint) le groupe de sa classe pour un niveau
    async openTeacherGroup({ teacher, niveau, annee, label }) {
      const ck = await fs.getDoc(fs.doc(db, 'classKeys', `${annee}_${niveau}_${teacher.id}`));
      if (ck.exists()) {
        const gid = ck.data().groupId;
        if (!gid) { const e = new Error('Un groupe existe déjà pour cette classe : demandez son code à un parent.'); e.code = 'class-exists'; throw e; }
        const mine = await fs.getDoc(gdoc(gid, 'members', uid()));
        if (!mine.exists()) await fs.setDoc(gdoc(gid, 'members', uid()), { joinedAt: Date.now(), label, childKey: '', role: 'teacher' });
        return this.checkJoin(gid);
      }
      return this.createGroup({ niveau, teacher, annee, label, childKey: '' });
    },

    async createGroup({ niveau, teacher, annee, label, childKey }) {
      const enseignant = `${teacher.genre} ${teacher.nom}`;
      // Une seule classe par enseignant, niveau et année : on évite deux groupes pour la même classe
      const classKey = `${annee}_${niveau}_${teacher.id}`;
      const kref = fs.doc(db, 'classKeys', classKey);
      if ((await fs.getDoc(kref)).exists()) {
        const e = new Error('Un groupe existe déjà pour cette classe. Demandez son code à un parent de la classe, puis utilisez « Rejoindre avec un code ».');
        e.code = 'class-exists'; throw e;
      }
      const gref = fs.doc(fs.collection(db, 'classGroups'));
      await fs.setDoc(kref, { createdBy: uid(), niveau, teacherId: teacher.id, groupId: gref.id });
      try {
        let code = newCode();
        for (let i = 0; i < 5; i++) {
          const ex = await fs.getDoc(fs.doc(db, 'classCodes', code));
          if (!ex.exists()) break;
          code = newCode();
        }
        await fs.setDoc(gref, { niveau, enseignant, teacherId: teacher.id, annee, code, createdBy: uid(), createdAt: Date.now() });
        await fs.setDoc(fs.doc(db, 'classCodes', code), { groupId: gref.id, createdBy: uid(), niveau });
        try { await fs.updateDoc(kref, { code }); } catch { /* sans gravité : complété plus tard */ }
        await fs.setDoc(gdoc(gref.id, 'members', uid()), { code, joinedAt: Date.now(), label, childKey, role: 'admin' });
        await this.ensureKid(gref.id);
        return { groupId: gref.id, code, niveau, enseignant, teacherId: teacher.id, annee, pending: false };
      } catch (e) {
        try { await fs.deleteDoc(kref); } catch { /* sans gravité */ }
        throw e;
      }
    },
    // La classe d'un enseignant pour un niveau et une année existe-t-elle déjà ? (on y entre sans jamais saisir de code)
    async findClass({ niveau, teacher, annee }) {
      const ck = await fs.getDoc(fs.doc(db, 'classKeys', `${annee}_${niveau}_${teacher.id}`));
      if (!ck.exists()) return null;
      const k = ck.data();
      if (!k.code) { const e = new Error('Cette classe vient d\'être ouverte mais n\'est pas encore prête. Réessayez un peu plus tard.'); e.code = 'class-not-ready'; throw e; }
      return { groupId: k.groupId, code: k.code, niveau, enseignant: `${teacher.genre} ${teacher.nom}`, annee };
    },
    // Anciennes classes : le créateur complète l'entrée avec le code pour que les autres parents entrent en choisissant l'enseignant
    async publishClassCode({ niveau, annee, teacherId, code }) {
      try { await fs.updateDoc(fs.doc(db, 'classKeys', `${annee}_${niveau}_${teacherId}`), { code }); } catch { /* seul le créateur peut */ }
    },
    // Fil du groupe : nouveaux documents ajoutés par les parents (alimenté aux étapes suivantes)
    async listFeed(gid) {
      const q = fs.query(fs.collection(db, 'classGroups', gid, 'feed'), fs.orderBy('createdAt', 'desc'), fs.limit(20));
      return (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, gid, ...d.data() }));
    },
    async postFeed(gid, { title, label }) {
      await fs.addDoc(fs.collection(db, 'classGroups', gid, 'feed'), { type: 'doc', title, label, authorUid: uid(), createdAt: Date.now() });
    },
    // Devoirs faits (avec date et parent) et évaluations : partagés entre les parents d'un même enfant
    async listDone(gid, key) {
      const d = await fs.getDoc(gdoc(gid, 'done', key));
      return d.exists() ? { items: d.data().items || {}, evals: d.data().evals || [] } : { items: {}, evals: [] };
    },
    async setDone(gid, key, cid, entry) {
      const ref = gdoc(gid, 'done', key);
      if (entry) await fs.setDoc(ref, { items: { [cid]: entry } }, { merge: true });
      else { try { await fs.updateDoc(ref, { ['items.' + cid]: fs.deleteField() }); } catch { /* rien à retirer */ } }
    },
    async addEval(gid, key, entry) { await fs.setDoc(gdoc(gid, 'done', key), { evals: fs.arrayUnion(entry) }, { merge: true }); },
    async setFullName(gid, key, name) { await fs.updateDoc(fs.doc(db, 'classGroups', gid, 'members', uid()), { fullName: name }); },
    // Direction : toutes les classes d'une année scolaire
    async listAllGroups(annee) {
      const snap = await fs.getDocs(fs.query(fs.collection(db, 'classGroups'), fs.where('annee', '==', annee)));
      return snap.docs.map((d) => ({ groupId: d.id, ...d.data() }));
    },
    // Liste des élèves d'un groupe (réservée à l'enseignant(e) du groupe par les règles Firestore)
    async listRoster(gid) {
      const snap = await fs.getDocs(fs.collection(db, 'classGroups', gid, 'members'));
      return rosterFrom(snap.docs.map((d) => d.data()));
    },
    // Contenus de la classe : pour toute la classe, ou pour des familles précises (une copie par enfant)
    async listContents(gid, myKey) {
      const me = uid(); const out = new Map();
      const add = (d) => { if (!out.has(d.id)) out.set(d.id, { id: d.id, gid, ...d.data(), mine: d.data().authorUid === me, _key: d.ref.parent.parent.id }); };
      const lim = fs.limit(100);
      const jobs = [fs.getDocs(fs.query(fs.collection(db, 'classGroups', gid, 'contents'), fs.orderBy('createdAt', 'desc'), lim)),
        fs.getDocs(fs.query(fs.collection(db, 'classGroups', gid, 'targeted', 'u-' + me, 'items'), fs.orderBy('createdAt', 'desc'), lim))];
      if (myKey) jobs.push(fs.getDocs(fs.query(fs.collection(db, 'classGroups', gid, 'targeted', myKey, 'items'), fs.orderBy('createdAt', 'desc'), lim)));
      const res = await Promise.allSettled(jobs);
      res.forEach((r) => { if (r.status === 'fulfilled') r.value.docs.forEach(add); });
      if (res.every((r) => r.status === 'rejected')) throw res[0].reason;
      return [...out.values()].sort((a, b) => b.createdAt - a.createdAt);
    },
    async addContent(gid, item, pages, aud) {
      const me = uid(); const b = fs.writeBatch(db); const now = Date.now();
      const cref = aud.type === 'classe' ? fs.doc(fs.collection(db, 'classGroups', gid, 'contents')) : fs.doc(fs.collection(db, 'classGroups', gid, 'targeted', 'u-' + me, 'items'));
      const cid = cref.id; const base = { ...item, authorUid: me, nPages: pages.length, createdAt: now };
      if (aud.type === 'classe') b.set(cref, { ...base, aud: 'classe' });
      else {
        const keys = [...new Set(aud.keys)].slice(0, 12);
        // L'enseignant(e) du groupe reçoit une copie de suivi : elle peut ainsi tout voir et supprimer dans sa classe
        let tuid = ''; try { const g = await fs.getDoc(fs.doc(db, 'classGroups', gid)); const t = await fs.getDoc(fs.doc(db, 'teachers', g.data().teacherId)); tuid = t.data()?.teacherUid || ''; } catch { /* sans gravité */ }
        const mods = [...new Set(['u-' + me, ...(tuid ? ['u-' + tuid] : [])])];
        const copies = [...keys, ...mods]; const labels = aud.labels || [];
        b.set(cref, { ...base, aud: 'kids', copies, kidLabels: labels });
        mods.filter((m) => m !== 'u-' + me).forEach((m) => b.set(fs.doc(db, 'classGroups', gid, 'targeted', m, 'items', cid), { ...base, aud: 'kids', copies, kidLabels: labels }));
        keys.forEach((k) => b.set(fs.doc(db, 'classGroups', gid, 'targeted', k, 'items', cid), { ...base, aud: 'kids' }));
      }
      pages.forEach((img, i) => b.set(fs.doc(db, 'classGroups', gid, 'pages', `${cid}_${i}`), { img, authorUid: me }));
      await b.commit(); return cid;
    },
    async getPages(gid, cid, n) {
      const out = [];
      for (let i = 0; i < n; i++) { const d = await fs.getDoc(fs.doc(db, 'classGroups', gid, 'pages', `${cid}_${i}`)); if (d.exists()) out.push(d.data().img); }
      return out;
    },
    async deleteContent(gid, x) {
      const b = fs.writeBatch(db);
      if (x.aud === 'kids') {
        const keys = x.copies && x.copies.length ? x.copies : [x._key].filter(Boolean);
        keys.forEach((k) => b.delete(fs.doc(db, 'classGroups', gid, 'targeted', k, 'items', x.id)));
      } else b.delete(fs.doc(db, 'classGroups', gid, 'contents', x.id));
      for (let i = 0; i < (x.nPages || 0); i++) b.delete(fs.doc(db, 'classGroups', gid, 'pages', `${x.id}_${i}`));
      await b.commit();
    },
    // Notifications personnelles (privées)
    async listNotifs() {
      const q = fs.query(fs.collection(db, 'users', uid(), 'notifications'), fs.orderBy('createdAt', 'desc'), fs.limit(30));
      return (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async addNotif(item) { await fs.addDoc(fs.collection(db, 'users', uid(), 'notifications'), { ...item, createdAt: Date.now() }); },

    // Retrouve un groupe à partir de son code (sans y entrer)
    async findGroup(codeRaw) {
      const code = codeRaw.trim().toUpperCase();
      const c = await fs.getDoc(fs.doc(db, 'classCodes', code));
      if (!c.exists()) throw new Error('Code introuvable. Vérifiez-le auprès de l\'autre parent.');
      return { groupId: c.data().groupId, code, niveau: c.data().niveau || null };
    },
    // Un enfant (prénom + initiale) est-il déjà inscrit dans ce groupe ?
    async kidExists(gid, key) {
      const k = await fs.getDoc(gdoc(gid, 'kids', key));
      return k.exists();
    },
    // Premier parent à inscrire cet enfant : entrée directe, sans validation
    async joinNew(gid, code, label, childKey) {
      const batch = fs.writeBatch(db);
      batch.set(gdoc(gid, 'members', uid()), { code, joinedAt: Date.now(), label, childKey, role: 'member' });
      batch.set(gdoc(gid, 'kids', childKey), { ownerUid: uid(), createdAt: Date.now() });
      await batch.commit();
      return this.checkJoin(gid);
    },
    // Demande à rejoindre pour un enfant déjà inscrit : son premier parent doit accepter
    async requestJoin(codeRaw, label, childKey) {
      const code = codeRaw.trim().toUpperCase();
      const c = await fs.getDoc(fs.doc(db, 'classCodes', code));
      if (!c.exists()) throw new Error('Code introuvable. Vérifiez-le auprès de l\'autre parent.');
      const gid = c.data().groupId;
      const already = await fs.getDoc(gdoc(gid, 'members', uid()));
      if (already.exists()) return { ...(await this.checkJoin(gid)), pending: false };
      const kid = await fs.getDoc(gdoc(gid, 'kids', childKey));
      if (!kid.exists()) { const e = new Error('Cet enfant n\'est plus inscrit dans le groupe.'); e.code = 'kid-gone'; throw e; }
      await fs.setDoc(gdoc(gid, 'pending', uid()), {
        code, label, childKey, ownerUid: kid.data().ownerUid, emailMasked: maskEmail(auth.currentUser.email), createdAt: Date.now(),
      });
      return { groupId: gid, code, pending: true };
    },
    async checkJoin(gid) {
      const m = await fs.getDoc(gdoc(gid, 'members', uid()));
      if (!m.exists()) return null;
      await this.ensureKid(gid);
      const g = await fs.getDoc(gdoc(gid));
      const d = g.data();
      return { groupId: gid, code: d.code, niveau: d.niveau, enseignant: d.enseignant, teacherId: d.teacherId, annee: d.annee, pending: false };
    },
    // Le premier parent inscrit pour un enfant en devient le référent : c'est lui qui valide les demandes pour cet enfant
    async ensureKid(gid) {
      try {
        const m = await fs.getDoc(gdoc(gid, 'members', uid()));
        const key = m.exists() && m.data().childKey;
        if (!key) return;
        const k = await fs.getDoc(gdoc(gid, 'kids', key));
        if (!k.exists()) await fs.setDoc(gdoc(gid, 'kids', key), { ownerUid: uid(), createdAt: Date.now() });
      } catch { /* pas bloquant */ }
    },
    // Chaque parent ne voit que les demandes concernant son propre enfant
    async listPending(gid) {
      await this.ensureKid(gid);
      const s = await fs.getDocs(fs.query(fs.collection(db, 'classGroups', gid, 'pending'), fs.where('ownerUid', '==', uid())));
      return s.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => a.createdAt - b.createdAt);
    },
    async approve(gid, applicantUid) {
      const p = await fs.getDoc(gdoc(gid, 'pending', applicantUid));
      if (!p.exists()) return;
      const d = p.data();
      await fs.setDoc(gdoc(gid, 'members', applicantUid), {
        code: d.code, joinedAt: Date.now(), label: d.label, childKey: d.childKey, role: 'member', approvedBy: uid(),
      });
      await fs.deleteDoc(gdoc(gid, 'pending', applicantUid));
    },
    reject: (gid, applicantUid) => fs.deleteDoc(gdoc(gid, 'pending', applicantUid)),
    async freeKid(gid, memberUid) {
      try {
        const m = await fs.getDoc(gdoc(gid, 'members', memberUid));
        const key = m.exists() && m.data().childKey;
        if (!key) return;
        const k = await fs.getDoc(gdoc(gid, 'kids', key));
        if (k.exists() && k.data().ownerUid === memberUid) await fs.deleteDoc(gdoc(gid, 'kids', key));
      } catch { /* pas bloquant */ }
    },
    async removeMember(gid, memberUid) {
      await this.freeKid(gid, memberUid);
      await fs.deleteDoc(gdoc(gid, 'members', memberUid));
    },
    async leaveGroup(gid) {
      await this.freeKid(gid, uid());
      await Promise.allSettled([fs.deleteDoc(gdoc(gid, 'members', uid())), fs.deleteDoc(gdoc(gid, 'pending', uid()))]);
    },
  };
}

/* ------------------------------------------------------------------- Local */
function localBackend() {
  const KEY = 'mc_local_v1';
  const load = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const save = (d) => localStorage.setItem(KEY, JSON.stringify(d));
  let cb = () => {};
  const rid = () => Math.random().toString(36).slice(2, 12);
  const acctId = (d) => d.acct || 'solo';
  // Chaque compte simulé (mode test) a son propre profil, ses enfants et ses notifications ; les groupes et l'annuaire sont communs
  const A = (d) => { d.accts = d.accts || {}; const k = acctId(d); d.accts[k] = d.accts[k] || {}; return d.accts[k]; };
  const meFor = (d) => {
    const k = acctId(d); const def = TEST_ACCTS.find((a) => a.id === k);
    const email = def?.kind === 'teacher' ? `${k}@ac-orleans-tours.fr` : def?.kind === 'direction' ? 'test.direction@ac-orleans-tours.fr' : '';
    return { uid: k, email, name: def?.label || 'Mode test', verified: true };
  };
  const findG = (d, gid) => Object.values(d.groups || {}).find((x) => x.groupId === gid);
  const pub = (g) => (g ? { ...g, members: undefined, pendingList: undefined, pending: false } : null);

  return {
    mode: 'local',
    onAuth(f) { cb = f; const d = load(); f(d.on ? meFor(d) : null); },
    async loginGoogle() { throw new Error('Connexion Google disponible après configuration de Firebase.'); },
    async loginEmail() { throw new Error('Connexion par adresse mail disponible après configuration de Firebase.'); },
    async resetPassword() {},
    async sendVerification() {},
    async refreshUser() { return meFor(load()); },
    async loginLocal() { const d = load(); d.on = true; save(d); cb(meFor(d)); },
    async logout() { const d = load(); d.on = false; save(d); cb(null); },

    // ----- mode test : comptes simulés, avec bascule de l'un à l'autre
    listAccts() { return TEST_ACCTS; },
    getAcct() { return acctId(load()); },
    switchAcct(id) { const d = load(); d.acct = id; save(d); },
    resetTest() { localStorage.removeItem(KEY); const d = seedTest(); d.on = true; save(d); },
    ensureSeed() { const d = load(); if (!d.seeded || d.ver !== SEED_VER) { const n = seedTest(); n.on = true; save(n); } },

    async getProfile() { return A(load()).profile || {}; },
    async saveProfile(p) { const d = load(); const a = A(d); a.profile = { ...(a.profile || {}), ...p }; save(d); },

    async listChildren() { return (A(load()).children || []).sort((a, b) => a.createdAt - b.createdAt); },
    async saveChild(c) {
      const d = load(); const a = A(d); a.children = a.children || [];
      const item = { ...c, id: c.id || rid(), createdAt: c.createdAt || Date.now() };
      const i = a.children.findIndex((x) => x.id === item.id);
      if (i >= 0) a.children[i] = item; else a.children.push(item);
      save(d); return item;
    },
    async deleteChild(id) { const d = load(); const a = A(d); a.children = (a.children || []).filter((c) => c.id !== id); save(d); },

    async isDirection() { return meFor(load()).email === 'test.direction@ac-orleans-tours.fr'; },
    async openTeacherGroup({ teacher, niveau, annee, label }) {
      const d = load(); d.groups = d.groups || {};
      const g = Object.values(d.groups).find((x) => x.teacherId === teacher.id && x.niveau === niveau && x.annee === annee);
      if (!g) return this.createGroup({ niveau, teacher, annee, label, childKey: '' });
      if (!g.members.some((m) => m.uid === acctId(d))) { g.members.push({ uid: acctId(d), label, childKey: '', joinedAt: Date.now(), role: 'teacher' }); save(d); }
      return pub(g);
    },
    async listRoster(gid) { const g = findG(load(), gid); return rosterFrom(g ? g.members : []); },
    async listDone(gid, key) { const g = findG(load(), gid); const x = (g && g.done && g.done[key]) || {}; return { items: x.items || {}, evals: x.evals || [] }; },
    async setDone(gid, key, cid, entry) { const d = load(); const g = findG(d, gid); g.done = g.done || {}; const x = g.done[key] = g.done[key] || { items: {}, evals: [] }; if (entry) x.items[cid] = entry; else delete x.items[cid]; save(d); },
    async addEval(gid, key, entry) { const d = load(); const g = findG(d, gid); g.done = g.done || {}; const x = g.done[key] = g.done[key] || { items: {}, evals: [] }; x.evals.push(entry); save(d); },
    async setFullName(gid, key, name) { const d = load(); const g = findG(d, gid); const m = g && g.members.find((x) => x.uid === acctId(d) && x.childKey === key); if (m) { m.fullName = name; save(d); } },
    async listAllGroups(annee) { return Object.values(load().groups || {}).filter((g) => g.annee === annee).map((g) => ({ ...g, members: undefined, pendingList: undefined, contents: undefined })); },
    async listContents(gid, myKey) {
      const d = load(); const g = findG(d, gid); const me = acctId(d);
      const tch = !!g && (d.teachers || []).some((t) => t.id === g.teacherId && t.teacherUid === me);
      return ((g && g.contents) || []).filter((x) => x.aud !== 'kids' || tch || x.authorUid === me || (myKey && (x.copies || []).includes(myKey)))
        .map((x) => ({ ...x, gid, mine: x.authorUid === me, kidLabels: x.authorUid === me || tch ? x.kidLabels : undefined, pages: undefined })).sort((a, b) => b.createdAt - a.createdAt);
    },
    async addContent(gid, item, pages, aud) {
      const d = load(); const g = findG(d, gid); g.contents = g.contents || []; const id = rid();
      g.contents.push({ id, ...item, authorUid: acctId(d), nPages: pages.length, pages, createdAt: Date.now(), aud: aud.type, ...(aud.type === 'kids' ? { copies: aud.keys, kidLabels: aud.labels || [] } : {}) });
      save(d); return id;
    },
    async getPages(gid, cid) { const g = findG(load(), gid); return ((g?.contents || []).find((x) => x.id === cid) || {}).pages || []; },
    async deleteContent(gid, x) { const d = load(); const g = findG(d, gid); g.contents = (g.contents || []).filter((k) => k.id !== x.id); save(d); },
    async listFeed() { return []; },
    async postFeed() {},
    async listNotifs() { return (A(load()).notifs || []).sort((a, b) => b.createdAt - a.createdAt); },
    async addNotif(item) { const d = load(); const a = A(d); a.notifs = a.notifs || []; a.notifs.push({ id: rid(), ...item, createdAt: Date.now() }); save(d); },
    async listTeachers() { return (load().teachers || []).sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom, 'fr')); },
    async registerTeacher({ genre, nom, prenom, niveaux, mine }) {
      const d = load(); d.teachers = d.teachers || [];
      const id = kidKey(nom, prenom);
      let t = d.teachers.find((x) => x.id === id);
      if (!t) { t = { id, genre, nom, prenom, niveaux, createdAt: Date.now() }; d.teachers.push(t); }
      else t.niveaux = [...new Set([...t.niveaux, ...niveaux])];
      if (mine && !t.teacherUid) t.teacherUid = acctId(d);
      save(d); return t;
    },
    async createGroup({ niveau, teacher, annee, label, childKey }) {
      const d = load(); d.groups = d.groups || {};
      if (Object.values(d.groups).some((x) => x.teacherId === teacher.id && x.niveau === niveau && x.annee === annee)) {
        const e = new Error('Un groupe existe déjà pour cette classe. Demandez son code à un parent de la classe, puis utilisez « Rejoindre avec un code ».'); e.code = 'class-exists'; throw e;
      }
      let code = newCode(); while (d.groups[code]) code = newCode();
      const g = { groupId: rid(), code, niveau, enseignant: `${teacher.genre} ${teacher.nom}`, teacherId: teacher.id, annee, pending: false,
        members: [{ uid: acctId(d), label, childKey, joinedAt: Date.now(), role: 'admin' }], pendingList: [] };
      d.groups[code] = g; save(d); return pub(g);
    },
    async findClass({ niveau, teacher, annee }) {
      const g = Object.values(load().groups || {}).find((x) => x.teacherId === teacher.id && x.niveau === niveau && x.annee === annee);
      return g ? { groupId: g.groupId, code: g.code, niveau, enseignant: g.enseignant, annee } : null;
    },
    async publishClassCode() {},
    async findGroup(codeRaw) {
      const g = (load().groups || {})[codeRaw.trim().toUpperCase()];
      if (!g) throw new Error('Code introuvable. Vérifiez-le auprès de l\'autre parent.');
      return { groupId: g.groupId, code: g.code, niveau: g.niveau };
    },
    async kidExists(gid, key) {
      const g = findG(load(), gid);
      return !!g && g.members.some((m) => m.childKey === key);
    },
    async joinNew(gid, code, label, childKey) {
      const d = load(); const g = findG(d, gid);
      g.members.push({ uid: acctId(d), label, childKey, joinedAt: Date.now(), role: 'member' });
      save(d); return pub(g);
    },
    async requestJoin(codeRaw, label, childKey) {
      const d = load(); const g = (d.groups || {})[codeRaw.trim().toUpperCase()];
      if (!g) throw new Error('Code introuvable. Vérifiez-le auprès de l\'autre parent.');
      const owner = g.members.find((m) => m.childKey === childKey);
      if (!owner) { const e = new Error('Cet enfant n\'est plus inscrit dans le groupe.'); e.code = 'kid-gone'; throw e; }
      g.pendingList = (g.pendingList || []).filter((p) => p.uid !== acctId(d));
      g.pendingList.push({ uid: acctId(d), label, childKey, ownerUid: owner.uid, emailMasked: 't***@test', createdAt: Date.now() });
      save(d); return { groupId: g.groupId, code: g.code, pending: true };
    },
    async checkJoin(gid) {
      const d = load(); const g = findG(d, gid);
      return g && g.members.some((m) => m.uid === acctId(d)) ? pub(g) : null;
    },
    async listPending(gid) {
      const d = load(); const g = findG(d, gid);
      return ((g && g.pendingList) || []).filter((p) => p.ownerUid === acctId(d));
    },
    async approve(gid, applicantUid) {
      const d = load(); const g = findG(d, gid);
      const p = (g.pendingList || []).find((x) => x.uid === applicantUid); if (!p) return;
      g.members.push({ uid: p.uid, label: p.label, childKey: p.childKey, joinedAt: Date.now(), role: 'member' });
      g.pendingList = g.pendingList.filter((x) => x.uid !== applicantUid); save(d);
    },
    async reject(gid, applicantUid) { const d = load(); const g = findG(d, gid); g.pendingList = (g.pendingList || []).filter((x) => x.uid !== applicantUid); save(d); },
    async removeMember() {},
    async leaveGroup(gid) {
      const d = load(); const g = findG(d, gid); if (!g) return;
      g.members = g.members.filter((m) => m.uid !== acctId(d)); g.pendingList = (g.pendingList || []).filter((x) => x.uid !== acctId(d)); save(d);
    },
  };
}

/* ------------------------------------------------ mode test : comptes et données fictives */
// Classes fictives : une par niveau, plus une classe à double niveau CM1-CM2 ; 20 élèves par classe
const CLASSES = [
  { id: 'CP', niveaux: ['CP'] }, { id: 'CE1', niveaux: ['CE1'] }, { id: 'CE2', niveaux: ['CE2'] },
  { id: 'CM1', niveaux: ['CM1'] }, { id: 'CM2', niveaux: ['CM2'] }, { id: 'Mixte', niveaux: ['CM1', 'CM2'], nom: 'CM1-CM2' },
];
const cName = (c) => c.nom || c.id;
export const TEST_ACCTS = [
  { id: 'papa', label: 'Khalid (papa, administrateur)', kind: 'parent', group: 'Ma famille' },
  { id: 'maman', label: 'Maman TEST', kind: 'parent', group: 'Ma famille' },
  ...CLASSES.map((c) => ({ id: 'fam' + c.id, label: `Parents fictifs ${cName(c)}`, kind: 'parent', group: 'Parents fictifs' })),
  ...CLASSES.map((c) => ({ id: 'prof' + c.id, label: `Enseignant(e) ${cName(c)}`, kind: 'teacher', group: 'Enseignants (une classe chacun)' })),
  { id: 'direction', label: 'Direction', kind: 'direction', group: 'Direction' },
];
const PRE = ['Léa', 'Noé', 'Inès', 'Tom', 'Zoé', 'Hugo', 'Jade', 'Nils', 'Lina', 'Théo', 'Emma', 'Adam', 'Rose', 'Ilan', 'Alix', 'Lucas', 'Anna', 'Sami', 'Clara', 'Enzo', 'Maya', 'Jules', 'Nour', 'Eliott', 'Lola', 'Aya', 'Axel', 'Mia', 'Yanis', 'Eva', 'Ayoub', 'Lény', 'Sara', 'Mathis', 'Ambre', 'Rayan', 'Camille', 'Naël', 'Louise', 'Malo'];
const FAM = ['Abi', 'Bar', 'Cor', 'Dav', 'Emo', 'Fab', 'Gar', 'Hen', 'Ivo', 'Jul', 'Kar', 'Lef', 'Mar', 'Nad', 'Oli', 'Per', 'Qui', 'Rob', 'Sim', 'Tho', 'Urb', 'Val', 'Wag', 'Xav', 'Yan', 'Zim', 'Bel', 'Cha', 'Dup', 'Eli', 'Fon', 'Gui', 'Hub', 'Jac', 'Lam', 'Mor', 'Noe', 'Pel', 'Rey', 'Sau'];
const SEED_VER = 3; // augmenter pour repartir de données de test propres chez tout le monde
function seedTest() {
  const annee = anneeScolaire(); const now = Date.now(); let n = 0;
  const d = { seeded: true, ver: SEED_VER, acct: 'papa', teachers: [], groups: {}, accts: {} };
  const child = (prenom, initiale, niveau, avatar, classe) => ({ id: 'c' + (++n), prenom, initiale, niveau, avatar, anneeScolaire: annee, historique: [{ annee, niveau }], classe: classe || null, createdAt: now + n });
  const gInfo = (g) => ({ groupId: g.groupId, code: g.code, niveau: g.niveau, enseignant: g.enseignant, annee, pending: false });
  const AV = ['🐼', '🦁', '🐯', '🐸', '🦄', '🐙', '🚀'];
  const selKey = kidKey('Selman', 'Tes'); const janKey = kidKey('Jandal', 'Tes');
  CLASSES.forEach((cl, ci) => {
    const genre = ci % 2 ? 'Monsieur' : 'Madame';
    const t = { id: kidKey('Test', cName(cl)), genre, nom: 'Test', prenom: cName(cl), niveaux: cl.niveaux, createdAt: now, teacherUid: 'prof' + cl.id };
    d.teachers.push(t);
    const tg = {}; let famDone = 0;
    cl.niveaux.forEach((lv, li) => {
      const hasTest = (cl.id === 'Mixte' && lv === 'CM1') || cl.id === 'CE1';
      const per = 20 / cl.niveaux.length - (hasTest ? 1 : 0); const used = new Set();
      const g = { groupId: `g-${cl.id}-${lv}`, code: `T${cl.id.slice(0, 2).toUpperCase()}${lv.slice(-2)}${li}`.slice(0, 6).toUpperCase(), niveau: lv, enseignant: `${genre} Test`, teacherId: t.id, annee, pending: false, pendingList: [],
        members: [{ uid: 'prof' + cl.id, label: `${genre} Test (enseignant)`, childKey: '', joinedAt: now, role: 'teacher' }] };
      const kids = [];
      for (let i = 0; kids.length < per; i++) {
        const pre = PRE[(i * 7 + ci * 3 + li * 5) % PRE.length]; const fam = FAM[(i * 11 + ci * 5 + li * 7) % FAM.length]; const k = kidKey(pre, fam);
        if (used.has(k)) continue; used.add(k); kids.push([pre, fam]);
      }
      const mine = [];
      kids.forEach(([pre, fam], k) => {
        const uidK = k < 2 && famDone < 2 + (cl.niveaux.length - 1) ? 'fam' + cl.id : `fake-${cl.id}-${lv}-${k}`;
        g.members.push({ uid: uidK, label: `${k % 2 ? 'Maman' : 'Papa'} de ${pre} ${fam}.`, childKey: kidKey(pre, fam), joinedAt: now, role: 'member', ...(k % 2 === 0 ? { fullName: fam + ['ard', 'ier', 'ot', 'eau', 'in'][(k + ci) % 5] } : {}) });
        if (uidK === 'fam' + cl.id) mine.push(child(pre, fam, lv, AV[k % AV.length], null));
      });
      // Selman TEST (CM2) dans la classe CM1-CM2, Jandal TEST (CE1) dans la classe de CE1 seul : papa et maman sont parents des deux
      if (cl.id === 'Mixte' && lv === 'CM1') ['papa', 'maman'].forEach((u) => g.members.push({ uid: u, label: `${u === 'papa' ? 'Papa' : 'Maman'} de Selman Tes.`, childKey: selKey, joinedAt: now, role: 'member', fullName: 'Test' }));
      if (cl.id === 'CE1') ['papa', 'maman'].forEach((u) => g.members.push({ uid: u, label: `${u === 'papa' ? 'Papa' : 'Maman'} de Jandal Tes.`, childKey: janKey, joinedAt: now, role: 'member', fullName: 'Test' }));
      d.groups[g.code] = g; tg[`${annee}_${lv}`] = { groupId: g.groupId, code: g.code };
      mine.forEach((c) => { c.classe = gInfo(g); });
      d.accts['fam' + cl.id] = d.accts['fam' + cl.id] || { profile: { role: 'autre', roleAutre: 'Parent', prenom: 'Famille test' }, children: [] };
      d.accts['fam' + cl.id].children.push(...mine); famDone += 1;
    });
    d.accts['prof' + cl.id] = { profile: { role: 'enseignant', prenom: cName(cl), teacher: { id: t.id, genre, nom: 'Test', prenom: cName(cl), niveaux: cl.niveaux }, teacherGroups: tg }, children: [] };
  });
  const gOf = (id, lv) => Object.values(d.groups).find((g) => g.groupId === `g-${id}-${lv}`);
  const mk = () => [{ ...child('Selman', 'Tes', 'CM1', '🦊', gInfo(gOf('Mixte', 'CM1'))), nomComplet: 'Test' }, { ...child('Jandal', 'Tes', 'CE1', '🐼', gInfo(gOf('CE1', 'CE1'))), nomComplet: 'Test' }];
  d.accts.papa = { profile: { role: 'papa', prenom: 'Khalid' }, children: mk() };
  d.accts.maman = { profile: { role: 'maman', prenom: 'Maman Test' }, children: mk() };
  d.accts.direction = { profile: { role: 'direction' }, children: [] };
  return d;
}
