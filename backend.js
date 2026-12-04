// Deux "moteurs" avec la même interface :
//  - Firebase (Auth + Firestore, forfait gratuit Spark)
//  - Local (mode test : tout est gardé dans le navigateur, aucune connexion)
const FB = 'https://www.gstatic.com/firebasejs/11.0.2/';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

// j***@gmail.com : permet de reconnaître une personne sans révéler son adresse
// Clé stable d'un enfant dans un groupe : prénom + initiale (ou 3 premières lettres du nom), sans accents ni espaces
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
        await fs.setDoc(gdoc(gref.id, 'members', uid()), { code, joinedAt: Date.now(), label, childKey, role: 'admin' });
        await this.ensureKid(gref.id);
        return { groupId: gref.id, code, niveau, enseignant, annee, pending: false };
      } catch (e) {
        try { await fs.deleteDoc(kref); } catch { /* sans gravité */ }
        throw e;
      }
    },
    // Fil du groupe : nouveaux documents ajoutés par les parents (alimenté aux étapes suivantes)
    async listFeed(gid) {
      const q = fs.query(fs.collection(db, 'classGroups', gid, 'feed'), fs.orderBy('createdAt', 'desc'), fs.limit(20));
      return (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, gid, ...d.data() }));
    },
    async postFeed(gid, { title, label }) {
      await fs.addDoc(fs.collection(db, 'classGroups', gid, 'feed'), { type: 'doc', title, label, authorUid: uid(), createdAt: Date.now() });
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
      return { groupId: gid, code: d.code, niveau: d.niveau, enseignant: d.enseignant, annee: d.annee, pending: false };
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
  const me = { uid: 'local', email: (load().sim === 'enseignant' ? 'test.enseignant@ac-orleans-tours.fr' : load().sim === 'direction' ? 'test.direction@ac-orleans-tours.fr' : ''), name: 'Mode test', verified: true };

  return {
    mode: 'local',
    onAuth(f) { cb = f; f(load().on ? me : null); },
    async loginGoogle() { throw new Error('Connexion Google disponible après configuration de Firebase.'); },
    async loginEmail() { throw new Error('Connexion par adresse mail disponible après configuration de Firebase.'); },
    async resetPassword() {},
    async sendVerification() {},
    async refreshUser() { return me; },
    async loginLocal() { const d = load(); d.on = true; save(d); cb(me); },
    async logout() { const d = load(); d.on = false; save(d); cb(null); },

    async getProfile() { return load().profile || {}; },
    async saveProfile(p) { const d = load(); d.profile = { ...(d.profile || {}), ...p }; save(d); },

    async listChildren() { return (load().children || []).sort((a, b) => a.createdAt - b.createdAt); },
    async saveChild(c) {
      const d = load(); d.children = d.children || [];
      const item = { ...c, id: c.id || rid(), createdAt: c.createdAt || Date.now() };
      const i = d.children.findIndex((x) => x.id === item.id);
      if (i >= 0) d.children[i] = item; else d.children.push(item);
      save(d); return item;
    },
    async deleteChild(id) { const d = load(); d.children = (d.children || []).filter((c) => c.id !== id); save(d); },

    async isDirection() { return load().sim === 'direction'; },
    async openTeacherGroup({ teacher, niveau, annee, label }) {
      const d = load(); d.groups = d.groups || {};
      let g = Object.values(d.groups).find((x) => x.teacherId === teacher.id && x.niveau === niveau && x.annee === annee);
      if (!g) return this.createGroup({ niveau, teacher, annee, label, childKey: '' });
      return { ...g, members: undefined };
    },
    setSim(v) { const d = load(); d.sim = v; d.profile = {}; save(d); },
    getSim() { return load().sim || 'parent'; },
    async listFeed() { return []; },
    async postFeed() {},
    async listNotifs() { return (load().notifs || []).sort((a, b) => b.createdAt - a.createdAt); },
    async addNotif(item) { const d = load(); d.notifs = d.notifs || []; d.notifs.push({ id: rid(), ...item, createdAt: Date.now() }); save(d); },
    async listTeachers() { return (load().teachers || []).sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom, 'fr')); },
    async registerTeacher({ genre, nom, prenom, niveaux }) {
      const d = load(); d.teachers = d.teachers || [];
      const id = kidKey(nom, prenom);
      let t = d.teachers.find((x) => x.id === id);
      if (!t) { t = { id, genre, nom, prenom, niveaux, createdAt: Date.now() }; d.teachers.push(t); }
      else t.niveaux = [...new Set([...t.niveaux, ...niveaux])];
      save(d); return t;
    },
    async createGroup({ niveau, teacher, annee, label, childKey }) {
      const d = load(); d.groups = d.groups || {};
      if (Object.values(d.groups).some((x) => x.teacherId === teacher.id && x.niveau === niveau && x.annee === annee)) {
        const e = new Error('Un groupe existe déjà pour cette classe. Demandez son code à un parent de la classe, puis utilisez « Rejoindre avec un code ».'); e.code = 'class-exists'; throw e;
      }
      let code = newCode(); while (d.groups[code]) code = newCode();
      const g = { groupId: rid(), code, niveau, enseignant: `${teacher.genre} ${teacher.nom}`, teacherId: teacher.id, annee, pending: false,
        members: [{ uid: 'local', label, childKey, joinedAt: Date.now(), role: 'admin' }] };
      d.groups[code] = g; save(d); return { ...g, members: undefined };
    },
    async findGroup(codeRaw) {
      const g = (load().groups || {})[codeRaw.trim().toUpperCase()];
      if (!g) throw new Error('Code introuvable (en mode test, seuls les codes créés sur cet appareil existent).');
      return { groupId: g.groupId, code: g.code, niveau: g.niveau };
    },
    async kidExists(gid, key) {
      const g = Object.values(load().groups || {}).find((x) => x.groupId === gid);
      return !!g && g.members.some((m) => m.childKey === key);
    },
    async joinNew(gid, code, label, childKey) {
      const d = load(); const g = Object.values(d.groups || {}).find((x) => x.groupId === gid);
      g.members.push({ uid: 'local-' + rid(), label, childKey, joinedAt: Date.now(), role: 'member' });
      save(d); return { ...g, members: undefined, pending: false };
    },
    async requestJoin(codeRaw) {
      const g = (load().groups || {})[codeRaw.trim().toUpperCase()];
      if (!g) throw new Error('Code introuvable (en mode test, seuls les codes créés sur cet appareil existent).');
      return { groupId: g.groupId, code: g.code, pending: true };
    },
    async checkJoin(gid) {
      const g = Object.values(load().groups || {}).find((x) => x.groupId === gid);
      return g ? { ...g, members: undefined } : null;
    },
    async listMembers(gid) {
      const g = Object.values(load().groups || {}).find((x) => x.groupId === gid);
      return g ? g.members : [];
    },
    async listPending() { return []; },
    async approve() {}, async reject() {}, async removeMember() {}, async leaveGroup() {},
  };
}
