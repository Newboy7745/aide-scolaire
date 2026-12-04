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

  return {
    mode: 'firebase',
    onAuth(cb) {
      authM.onAuthStateChanged(auth, (u) =>
        cb(u ? { uid: u.uid, email: u.email, name: u.displayName } : null));
    },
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
        if (!pw2) return 'confirm'; // on demande de confirmer le mot de passe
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
    logout: () => authM.signOut(auth),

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

    async createGroup({ niveau, enseignant, ecole, annee }) {
      let code = newCode();
      for (let i = 0; i < 5; i++) {
        const ex = await fs.getDoc(fs.doc(db, 'classCodes', code));
        if (!ex.exists()) break;
        code = newCode();
      }
      const gref = fs.doc(fs.collection(db, 'classGroups'));
      await fs.setDoc(gref, { niveau, enseignant, ecole, annee, code, createdBy: uid(), createdAt: Date.now() });
      await fs.setDoc(fs.doc(db, 'classCodes', code), { groupId: gref.id, createdBy: uid() });
      await fs.setDoc(fs.doc(db, 'classGroups', gref.id, 'members', uid()), { code, joinedAt: Date.now() });
      return { groupId: gref.id, code, niveau, enseignant, ecole, annee };
    },
    async joinGroup(codeRaw) {
      const code = codeRaw.trim().toUpperCase();
      const c = await fs.getDoc(fs.doc(db, 'classCodes', code));
      if (!c.exists()) throw new Error('Code introuvable. Vérifiez-le auprès de l\'autre parent.');
      const gid = c.data().groupId;
      await fs.setDoc(fs.doc(db, 'classGroups', gid, 'members', uid()), { code, joinedAt: Date.now() });
      const g = await fs.getDoc(fs.doc(db, 'classGroups', gid));
      const d = g.data();
      return { groupId: gid, code, niveau: d.niveau, enseignant: d.enseignant, ecole: d.ecole, annee: d.annee };
    },
    async countMembers(gid) {
      const s = await fs.getDocs(fs.collection(db, 'classGroups', gid, 'members'));
      return s.size;
    },
    leaveGroup: (gid) => fs.deleteDoc(fs.doc(db, 'classGroups', gid, 'members', uid())),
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

  return {
    mode: 'local',
    onAuth(f) { cb = f; f(load().on ? { uid: 'local', email: 'mode-test@local', name: 'Mode test' } : null); },
    async loginGoogle() { throw new Error('Connexion Google disponible après configuration de Firebase.'); },
    async loginEmail() { throw new Error('Connexion par adresse mail disponible après configuration de Firebase.'); },
    async resetPassword() {},
    async loginLocal() { const d = load(); d.on = true; save(d); cb({ uid: 'local', email: 'mode-test@local', name: 'Mode test' }); },
    async logout() { const d = load(); d.on = false; save(d); cb(null); },

    async listChildren() { return (load().children || []).sort((a, b) => a.createdAt - b.createdAt); },
    async saveChild(c) {
      const d = load(); d.children = d.children || [];
      const item = { ...c, id: c.id || rid(), createdAt: c.createdAt || Date.now() };
      const i = d.children.findIndex((x) => x.id === item.id);
      if (i >= 0) d.children[i] = item; else d.children.push(item);
      save(d); return item;
    },
    async deleteChild(id) { const d = load(); d.children = (d.children || []).filter((c) => c.id !== id); save(d); },

    async createGroup({ niveau, enseignant, ecole, annee }) {
      const d = load(); d.groups = d.groups || {};
      let code = newCode(); while (d.groups[code]) code = newCode();
      const g = { groupId: rid(), code, niveau, enseignant, ecole, annee, members: 1 };
      d.groups[code] = g; save(d); return g;
    },
    async joinGroup(codeRaw) {
      const d = load(); const g = (d.groups || {})[codeRaw.trim().toUpperCase()];
      if (!g) throw new Error('Code introuvable (en mode test, seuls les codes créés sur cet appareil existent).');
      return g;
    },
    async countMembers(gid) {
      const d = load(); const g = Object.values(d.groups || {}).find((x) => x.groupId === gid);
      return g ? g.members : 1;
    },
    async leaveGroup() {},
  };
}
