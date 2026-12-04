import { CFG, configured, SHARE_URL, shareConfigured } from './firebase-config.js';
import { NIVEAUX, SUBJECTS, AVATARS, anneeScolaire, niveauSuivant, domainesPour } from './data.js';
import { createBackend } from './backend.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  ready: false, user: null, children: [], activeId: null,
  tab: 'home', subject: null, modal: null, error: '', busy: false,
  mailOpen: false, needConfirm: false, mailEmail: '', members: {}, fatal: '',
};
let B, FB, LB;
let deferredPrompt = null;

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (S.ready) render(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('Application installée ✅'); render(); });

function toast(msg) {
  $toast.textContent = msg; $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 3200);
}

const noAccount = () => configured && B === LB;
const active = () => S.children.find((c) => c.id === S.activeId) || S.children[0] || null;
const curYear = anneeScolaire();

/* ================================================================ démarrage */
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  LB = await createBackend(CFG, false);
  if (configured) {
    try { FB = await createBackend(CFG, true); } catch { FB = null; S.fbDown = true; }
  }
  B = (!FB || localStorage.getItem('mc_mode') === 'local') ? LB : FB;
  const handler = (which) => async (user) => {
    if (B !== which) return;
    S.user = user;
    if (user) {
      try { S.children = await B.listChildren(); } catch (e) { toast('Lecture impossible : ' + (e.message || e)); S.children = []; }
      const saved = localStorage.getItem('mc_active');
      S.activeId = S.children.find((c) => c.id === saved)?.id || S.children[0]?.id || null;
    } else { S.children = []; S.activeId = null; }
    S.ready = true; S.tab = 'home'; S.subject = null; S.modal = null; render();
  };
  LB.onAuth(handler(LB));
  if (FB) FB.onAuth(handler(FB));
}

/* ================================================================== rendu */
function render() {
  if (!S.ready) return;
  if (S.fatal) { $app.innerHTML = `<div class="login"><div class="logo">📡</div><h1>Hors connexion</h1><p class="tag">${esc(S.fatal)}</p><button class="btn" data-a="reload">Réessayer</button></div>`; return; }
  if (!S.user) { $app.innerHTML = loginView(); return; }
  if (!S.children.length) { $app.innerHTML = welcomeView(); return; }
  $app.innerHTML = shellView();
}

const DEVICES = `<span class="devices" aria-hidden="true">
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>
  <svg viewBox="0 0 28 24" width="28" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="20" height="13" rx="1.8"/><path d="M1.5 20.5h25"/></svg></span>`;
function installButton() {
  if (isStandalone()) return '';
  return `<button class="btn soft" data-a="install">${DEVICES} Installer l'application</button>
    <p class="hint" style="text-align:center;margin-top:6px">Téléphone, tablette ou ordinateur : fonctionne sur tous les appareils.</p>`;
}
function shareButton() {
  return `<button class="btn soft" data-a="share">🔗 Partager l'application</button>`;
}

/* ---------- connexion ---------- */
function loginView() {
  const local = !configured;
  return `<div class="login">
    <img class="brand-logo" src="icon-192.png" alt="" width="132" height="132">
    <img class="wordmark" src="logo-texte.png" alt="Aide scolaire - École des Sablons">
    <p class="tag">Leçons, devoirs et exercices du CP au CM2,<br>avec un suivi pour chaque enfant.</p>
    ${local ? `<div class="card soft"><b>Mode test</b><p class="muted">Firebase n'est pas encore configuré : tout est gardé sur cet appareil. Les connexions Google et mail s'activeront après la configuration (voir MODE_EMPLOI).</p></div>
      <button class="btn" data-a="local">Essayer l'application</button>` : ''}
    ${S.fbDown ? '' : `<button class="btn google" data-a="google">
      <svg width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 12-2.1 16-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
      Continuer avec Google</button>
    ${S.mailOpen ? mailForm() : `<button class="btn ghost" data-a="showmail">✉️ Continuer avec une autre adresse mail</button>`}`}
    ${S.error && !S.mailOpen ? `<p class="err">${esc(S.error)}</p>` : ''}
    <p class="sep">Gmail, Hotmail, Outlook, Yahoo… toutes les adresses fonctionnent.<br>Avec Google : un seul clic, rien à créer.</p>
    ${!local ? `<button class="btn ghost" data-a="local" style="margin-top:14px">👤 Continuer sans compte</button>
      <p class="hint" style="text-align:center">Sans compte, les enfants et l'historique restent sur cet appareil uniquement, et les groupes de classe ne sont pas disponibles.</p>` : ''}
    ${S.fbDown ? `<p class="err">Connexion au service indisponible pour le moment (vérifiez internet). Vous pouvez continuer sans compte.</p>` : ''}
    ${installButton()}
    ${shareButton()}
  </div>${modalView()}`;
}

function mailForm() {
  return `<form class="card" data-form="mail" style="margin-top:10px">
    <label for="m-email">Adresse mail</label>
    <input id="m-email" type="email" autocomplete="email" inputmode="email" required value="${esc(S.mailEmail)}" placeholder="prenom@exemple.fr">
    <label for="m-pw">Mot de passe</label>
    <input id="m-pw" type="password" autocomplete="current-password" minlength="6" required placeholder="6 caractères minimum" value="${esc(S.mailPw || '')}">
    <p class="hint">Ce n'est <b>pas</b> le mot de passe de votre messagerie : c'est un mot de passe propre à cette application, que vous choisissez ici.</p>
    ${S.needConfirm ? `<label for="m-pw2">Confirmez le mot de passe</label>
      <input id="m-pw2" type="password" autocomplete="new-password" minlength="6" required>
      <p class="hint">Première connexion avec cette adresse : choisissez un mot de passe et confirmez-le, l'accès sera créé automatiquement. Si vous avez déjà utilisé cette adresse, vérifiez le mot de passe.</p>` : ''}
    ${S.error ? `<p class="err">${esc(S.error)}</p>` : ''}
    <button class="btn" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Connexion…' : 'Continuer'}</button>
    <button class="link" type="button" data-a="forgot">Mot de passe oublié ?</button>
  </form>`;
}

/* ---------- premier enfant ---------- */
function welcomeView() {
  return `<div class="login">
    <div class="logo">👋</div>
    <h1>Bienvenue !</h1>
    <p class="tag">Ajoutez votre premier enfant pour personnaliser l'application.</p>
    ${childForm(null, true)}
    <button class="link" data-a="logout">Se déconnecter</button>
  </div>`;
}

function childForm(c, first = false) {
  return `<form class="card" data-form="child" data-id="${esc(c?.id || '')}">
    <label for="c-prenom">Prénom de l'enfant</label>
    <input id="c-prenom" required maxlength="30" autocomplete="off" value="${esc(c?.prenom || '')}" placeholder="Ex. Selman">
    <label for="c-niveau">Niveau scolaire (année ${curYear})</label>
    <select id="c-niveau">${NIVEAUX.map((n) => `<option ${((c?.niveau) || 'CE1') === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label>Avatar</label>
    <div class="avatars">${AVATARS.map((a, i) => `<label><input type="radio" name="avatar" value="${a}" ${((c?.avatar) || AVATARS[0]) === a ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div>
    ${S.error ? `<p class="err">${esc(S.error)}</p>` : ''}
    <button class="btn" type="submit">${first ? 'Commencer' : 'Enregistrer'}</button>
    ${first ? '' : `<button class="btn ghost" type="button" data-a="closeModal">Annuler</button>`}
  </form>`;
}

/* ---------- application principale ---------- */
function shellView() {
  const c = active();
  const h = new Date().getHours();
  const hello = h >= 18 || h < 5 ? 'Bonsoir' : 'Bonjour';
  let body = '';
  let head = '';
  if (S.tab === 'home' && S.subject) {
    const sub = SUBJECTS.find((s) => s.id === S.subject);
    head = `<button class="back" data-a="back">← Retour</button><h1>${sub.emoji} ${esc(sub.nom)}</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = subjectView(sub, c);
  } else if (S.tab === 'home') {
    head = `<h1>${hello} ${esc(c.prenom)} ${esc(c.avatar || '')}</h1><p class="sub">${esc(c.niveau)} · année ${esc(curYear)}</p>`;
    body = homeView(c);
  } else if (S.tab === 'devoirs') {
    head = `<h1>Devoirs</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = devoirsView();
  } else if (S.tab === 'classe') {
    head = `<h1>Ma classe</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = classeView(c);
  } else {
    head = `<h1>Profil</h1><p class="sub">${esc(S.user.email || 'Sans compte · cet appareil')}</p>`;
    body = profilView();
  }
  const chips = S.children.length > 1 || S.tab !== 'profil'
    ? `<div class="chips">${S.children.map((k) => `<button class="chip ${k.id === c.id ? 'on' : ''}" data-a="switch" data-id="${k.id}">${esc(k.avatar || '🙂')} ${esc(k.prenom)}</button>`).join('')}</div>` : '';
  const nav = [['home', '🏠', 'Accueil'], ['devoirs', '📝', 'Devoirs'], ['classe', '👥', 'Classe'], ['profil', '⚙️', 'Profil']]
    .map(([id, ic, lb]) => `<button class="${S.tab === id ? 'on' : ''}" data-a="tab" data-id="${id}"><span class="ic">${ic}</span>${lb}</button>`).join('');
  return `<header class="top">${head}${S.tab === 'profil' ? '' : chips}</header>
    <main class="main">${body}</main><nav class="nav">${nav}</nav>${modalView()}`;
}

function yearBanner(c) {
  if (c.anneeScolaire === curYear) return '';
  const next = niveauSuivant(c.niveau);
  return `<div class="banner"><b>🎓 Nouvelle année scolaire ${esc(curYear)}</b>
    ${esc(c.prenom)} était en ${esc(c.niveau)} en ${esc(c.anneeScolaire)}.${next ? ` Passe-t-il en ${next} ?` : ' Il termine le cycle du primaire.'}
    <div class="btns">
      ${next ? `<button class="btn small" data-a="yearUp">Oui, passer en ${next}</button>` : ''}
      <button class="btn small ghost" data-a="yearStay">Reste en ${esc(c.niveau)}</button>
    </div></div>`;
}

function homeView(c) {
  return `${yearBanner(c)}
    <div class="card soft"><h3>📝 Devoirs du jour</h3><p class="muted">Les devoirs de la maîtresse ou du maître apparaîtront ici (étape 3).</p></div>
    <div class="section-title">Mes matières</div>
    <div class="grid">${SUBJECTS.map((s) => `<button class="subject" style="--c:${s.couleur}" data-a="openSubject" data-id="${s.id}">
      <span class="em">${s.emoji}</span><b>${esc(s.nom)}</b><span>0 leçon</span></button>`).join('')}</div>`;
}

function subjectView(sub, c) {
  const doms = domainesPour(sub, c.niveau);
  return `<div class="card soft"><b>Leçons de ${esc(c.niveau)}</b><p class="muted">L'ajout de leçons (programme, photo ou PDF) et les exercices générés arrivent aux étapes 2 et 4. Les domaines ci-dessous sont déjà prêts.</p></div>
    ${doms.map((d) => `<div class="card dom" style="--c:${sub.couleur}"><div class="dot"></div><div class="grow"><b>${esc(d.nom)}</b><p class="muted">Aucune leçon pour le moment</p></div><span class="badge">0</span></div>`).join('')}`;
}

function devoirsView() {
  return `<div class="card empty"><div class="big">📝</div><h3>Les devoirs arrivent à l'étape 3</h3>
    <p class="muted">Vous collerez le texte du cahier de textes (ou une capture d'écran) : l'application retrouvera l'exercice demandé, l'enfant le fera, et le parent pourra afficher la correction.</p></div>`;
}

/* ---------- classe ---------- */
function groupLabel(g) { return `${g.niveau} · ${g.enseignant}${g.ecole ? ' · ' + g.ecole : ''}`; }

function classeView(c) {
  if (noAccount()) {
    return `<div class="card empty"><div class="big">👥</div><h3>Groupe de classe</h3>
      <p class="muted">Les groupes de classe ont besoin d'une connexion (Google ou adresse mail) pour partager les contenus entre parents.</p>
      <button class="btn" data-a="logout">Se connecter</button></div>`;
  }
  if (c.classe) {
    const n = S.members[c.classe.groupId];
    if (n === undefined) loadMembers(c.classe.groupId);
    return `<div class="card"><h3>${esc(groupLabel(c.classe))}</h3>
      <p class="muted">Année ${esc(c.classe.annee)} · ${n === undefined ? '…' : n} parent${n > 1 ? 's' : ''} dans le groupe</p>
      <div class="code">${esc(c.classe.code)}</div>
      <p class="hint">Donnez ce code aux autres parents de la même classe : ils retrouveront les leçons et exercices déjà ajoutés par le groupe.</p>
      <button class="btn" data-a="shareCode">📤 Envoyer le code</button>
      <button class="btn danger" data-a="leaveClass">Quitter ce groupe</button></div>`;
  }
  return `<div class="card soft"><b>Groupe de classe</b><p class="muted">Un groupe réunit les parents d'un même niveau avec le même enseignant. Les contenus ajoutés par l'un sont partagés avec les autres (uniquement le texte, jamais les photos ni les réponses des enfants).</p></div>
    <form class="card" data-form="createClass"><h3>Créer le groupe de ${esc(c.prenom)}</h3>
      <label for="g-ens">Nom de l'enseignant(e)</label>
      <input id="g-ens" required maxlength="40" placeholder="Ex. Mme Martin">
      <label for="g-eco">École (facultatif)</label>
      <input id="g-eco" maxlength="50" placeholder="Ex. École Jean Moulin, Orléans">
      <p class="hint">Niveau : ${esc(c.niveau)} · année ${esc(curYear)}</p>
      ${S.error && S.modal === null && S.errorFor === 'create' ? `<p class="err">${esc(S.error)}</p>` : ''}
      <button class="btn" type="submit">Créer et obtenir le code</button></form>
    <form class="card" data-form="joinClass"><h3>Rejoindre avec un code</h3>
      <label for="g-code">Code reçu d'un autre parent</label>
      <input id="g-code" required maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="Ex. K7P3QX" style="text-transform:uppercase;letter-spacing:3px">
      ${S.error && S.errorFor === 'join' ? `<p class="err">${esc(S.error)}</p>` : ''}
      <button class="btn" type="submit">Rejoindre</button></form>`;
}

async function loadMembers(gid) {
  S.members[gid] = null;
  try { S.members[gid] = await B.countMembers(gid); } catch { S.members[gid] = 1; }
  if (S.tab === 'classe') render();
}

/* ---------- profil ---------- */
function profilView() {
  return `<div class="section-title" style="margin-top:4px">Mes enfants</div>
    ${S.children.map((c) => `<div class="card row"><div class="avatar">${esc(c.avatar || '🙂')}</div>
      <div class="grow"><b>${esc(c.prenom)}</b><p class="muted">${esc(c.niveau)} · ${esc(c.anneeScolaire)}</p>
      <p class="hint" style="margin-top:2px">${(c.historique || []).map((h) => `${esc(h.annee)} : ${esc(h.niveau)}`).join(' → ')}</p></div>
      <button class="btn small soft" data-a="editChild" data-id="${c.id}">Modifier</button></div>`).join('')}
    <button class="btn" data-a="addChild">＋ Ajouter un enfant</button>
    <div class="section-title">Application</div>
    ${installButton()}${shareButton()}
    <div class="section-title">Compte</div>
    <div class="card">${noAccount()
      ? `<p class="muted"><b>Utilisation sans compte.</b> Les enfants et l'historique restent sur cet appareil. Pour les retrouver sur d'autres appareils et utiliser les groupes de classe, connectez-vous avec Google ou une adresse mail.</p>
         <button class="btn" data-a="logout">Me connecter</button>`
      : `<p class="muted">Connecté avec <b>${esc(S.user.email || 'mode test')}</b>${B.mode === 'local' ? ' (mode test sur cet appareil)' : ''}.<br>Plusieurs enfants peuvent partager la même adresse, chacun garde son historique.</p>
         <button class="btn ghost" data-a="logout">Se déconnecter</button>`}</div>
    <p class="hint" style="text-align:center">Aide scolaire · École des Sablons · étape 1</p>`;
}

/* ---------- fenêtres ---------- */
function modalView() {
  if (!S.modal) return '';
  const m = S.modal;
  let inner = '';
  if (m.type === 'child') {
    const c = m.id ? S.children.find((k) => k.id === m.id) : null;
    inner = `<h2>${c ? 'Modifier ' + esc(c.prenom) : 'Nouvel enfant'}</h2>${childForm(c)}
      ${c ? `<button class="btn danger" data-a="delChild" data-id="${c.id}">Supprimer cet enfant</button>` : ''}`;
  } else if (m.type === 'install') {
    inner = `<h2>📲 Installer l'application</h2>
      ${isIOS() ? `<p class="muted" style="margin-top:8px">Sur iPhone / iPad (dans Safari) :</p>
        <ol class="muted"><li>Touchez le bouton <b>Partager</b> (carré avec une flèche).</li><li>Choisissez <b>Sur l'écran d'accueil</b>.</li><li>Touchez <b>Ajouter</b>.</li></ol>`
      : `<p class="muted" style="margin-top:8px">Le navigateur ne propose pas l'installation automatique pour l'instant.</p>
        <ol class="muted"><li><b>Android (Chrome)</b> : menu ⋮ puis <b>Installer l'application</b> ou <b>Ajouter à l'écran d'accueil</b>.</li>
        <li><b>Ordinateur (Chrome, Edge)</b> : icône d'installation à droite de la barre d'adresse.</li>
        <li><b>Samsung Internet</b> : menu ☰ puis <b>Ajouter la page à</b> → écran d'accueil.</li></ol>`}
      <button class="btn" data-a="closeModal">Compris</button>`;
  }
  return `<div class="overlay" data-a="overlay"><div class="sheet">${inner}</div></div>`;
}

/* ================================================================ actions */
function setError(msg, f) { S.error = msg; S.errorFor = f || ''; }

async function saveChild(c) {
  const saved = await B.saveChild(c);
  const i = S.children.findIndex((k) => k.id === saved.id);
  if (i >= 0) S.children[i] = saved; else S.children.push(saved);
  return saved;
}

async function leaveGroupIfUnused(groupId, exceptId) {
  const still = S.children.some((k) => k.id !== exceptId && k.classe?.groupId === groupId);
  if (!still) { try { await B.leaveGroup(groupId); } catch { /* sans gravité */ } }
}

const actions = {
  reload: () => location.reload(),
  async google() {
    setError(''); try { await B.loginGoogle(); } catch (e) { setError(e.message); render(); }
  },
  async local() { localStorage.setItem('mc_mode', 'local'); B = LB; await LB.loginLocal(); },
  showmail() { S.mailOpen = true; setError(''); render(); },
  async forgot() {
    const email = document.getElementById('m-email')?.value.trim();
    if (!email) { setError('Saisissez d\'abord votre adresse mail.'); render(); return; }
    S.mailEmail = email;
    try { await B.resetPassword(email); setError(''); toast('Si ce compte existe, un mail de réinitialisation a été envoyé.'); } catch (e) { setError(frError(e)); }
    render();
  },
  async logout() {
    const wasLocal = B === LB;
    await B.logout();
    if (wasLocal && FB) {
      localStorage.removeItem('mc_mode'); B = FB;
      S.user = null; S.children = []; S.activeId = null; S.tab = 'home'; render();
    }
  },
  switch(t) { S.activeId = t.dataset.id; localStorage.setItem('mc_active', S.activeId); S.subject = null; render(); },
  tab(t) { S.tab = t.dataset.id; S.subject = null; setError(''); render(); window.scrollTo(0, 0); },
  openSubject(t) { S.subject = t.dataset.id; render(); window.scrollTo(0, 0); },
  back() { S.subject = null; render(); },
  addChild() { setError(''); S.modal = { type: 'child' }; render(); },
  editChild(t) { setError(''); S.modal = { type: 'child', id: t.dataset.id }; render(); },
  closeModal() { S.modal = null; setError(''); render(); },
  overlay(t, e) { if (e.target === t) actions.closeModal(); },
  async delChild(t) {
    const c = S.children.find((k) => k.id === t.dataset.id);
    if (!c || !confirm(`Supprimer ${c.prenom} et tout son historique ?`)) return;
    await B.deleteChild(c.id);
    if (c.classe) await leaveGroupIfUnused(c.classe.groupId, c.id);
    S.children = S.children.filter((k) => k.id !== c.id);
    S.activeId = S.children[0]?.id || null; S.modal = null; render(); toast('Enfant supprimé');
  },
  async yearUp() {
    const c = active(); const next = niveauSuivant(c.niveau);
    const old = c.classe;
    const upd = { ...c, niveau: next, anneeScolaire: curYear, classe: null, historique: [...(c.historique || []), { annee: curYear, niveau: next }] };
    await saveChild(upd); if (old) await leaveGroupIfUnused(old.groupId, c.id);
    render(); toast(`${c.prenom} passe en ${next} 🎉`);
  },
  async yearStay() {
    const c = active(); const old = c.classe;
    const upd = { ...c, anneeScolaire: curYear, classe: null, historique: [...(c.historique || []), { annee: curYear, niveau: c.niveau }] };
    await saveChild(upd); if (old) await leaveGroupIfUnused(old.groupId, c.id);
    render();
  },
  async leaveClass() {
    const c = active(); if (!c.classe || !confirm('Quitter ce groupe de classe ?')) return;
    const gid = c.classe.groupId;
    await saveChild({ ...c, classe: null }); await leaveGroupIfUnused(gid, c.id); render();
  },
  async shareCode() {
    const c = active(); const g = c.classe;
    const text = `Rejoins notre classe (${groupLabel(g)}) dans l'application Aide scolaire - École des Sablons avec le code : ${g.code}`;
    await shareOrCopy({ title: 'Aide scolaire - École des Sablons', text }, text);
  },
  async install() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch { /* ignoré */ }
      deferredPrompt = null; render();
    } else { S.modal = { type: 'install' }; render(); }
  },
  async share() {
    if (!shareConfigured) { toast('Ajoutez votre lien TinyURL dans firebase-config.js (SHARE_URL)'); return; }
    const text = 'Aide scolaire - École des Sablons : leçons, devoirs et exercices du CP au CM2 👉 ' + SHARE_URL;
    await shareOrCopy({ title: 'Aide scolaire - École des Sablons', text: 'Leçons, devoirs et exercices du CP au CM2', url: SHARE_URL }, text);
  },
};

async function shareOrCopy(data, fallbackText) {
  try {
    if (navigator.share) { await navigator.share(data); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(fallbackText); toast('Copié dans le presse-papiers 📋'); }
  catch { prompt('Copiez ce texte :', fallbackText); }
}

function frError(e) {
  const m = {
    'auth/invalid-email': 'Adresse mail invalide.',
    'auth/weak-password': 'Mot de passe trop court (6 caractères minimum).',
    'auth/too-many-requests': 'Trop d\'essais. Patientez quelques minutes.',
    'auth/network-request-failed': 'Pas de connexion internet.',
    'auth/unauthorized-domain': 'Domaine non autorisé dans Firebase (voir MODE_EMPLOI).',
    'auth/operation-not-allowed': 'Ce mode de connexion n\'est pas activé dans Firebase.',
    'permission-denied': 'Accès refusé : vérifiez les règles Firestore.',
  };
  return m[e.code] || e.message || 'Erreur inconnue.';
}

/* ---------- événements ---------- */
$app.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-a]');
  if (!t) return;
  const fn = actions[t.dataset.a];
  if (!fn) return;
  try { await fn(t, e); } catch (err) { toast(frError(err)); }
});

$app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.closest('form'); if (!f) return;
  const kind = f.dataset.form;
  try {
    if (kind === 'mail') {
      const email = f.querySelector('#m-email').value.trim();
      const pw = f.querySelector('#m-pw').value;
      const pw2 = f.querySelector('#m-pw2')?.value || '';
      S.mailEmail = email; S.mailPw = pw; S.busy = true; setError(''); render();
      try {
        const r = await B.loginEmail(email, pw, S.needConfirm ? pw2 : '');
        S.busy = false;
        if (r !== 'confirm') S.mailPw = '';
        if (r === 'confirm') { S.needConfirm = true; setError(''); }
        render();
      } catch (err) { S.busy = false; setError(frError(err)); render(); }
    } else if (kind === 'child') {
      const prenom = f.querySelector('#c-prenom').value.trim();
      const niveau = f.querySelector('#c-niveau').value;
      const avatar = f.querySelector('input[name=avatar]:checked')?.value || AVATARS[0];
      if (!prenom) return;
      const id = f.dataset.id;
      if (id) {
        const c = S.children.find((k) => k.id === id);
        const changed = c.niveau !== niveau;
        const hist = (c.historique || []).map((h) => (h.annee === curYear ? { ...h, niveau } : h));
        if (!hist.some((h) => h.annee === curYear)) hist.push({ annee: curYear, niveau });
        const old = c.classe;
        await saveChild({ ...c, prenom, niveau, avatar, classe: changed ? null : c.classe, historique: hist, anneeScolaire: c.anneeScolaire === curYear || changed ? curYear : c.anneeScolaire });
        if (changed && old) await leaveGroupIfUnused(old.groupId, c.id);
        toast('Modifications enregistrées');
      } else {
        const saved = await saveChild({ prenom, niveau, avatar, anneeScolaire: curYear, historique: [{ annee: curYear, niveau }], classe: null });
        S.activeId = saved.id; localStorage.setItem('mc_active', saved.id);
        toast(`Bienvenue ${prenom} !`);
      }
      S.modal = null; setError(''); render();
    } else if (kind === 'createClass') {
      const c = active();
      const enseignant = f.querySelector('#g-ens').value.trim();
      const ecole = f.querySelector('#g-eco').value.trim();
      try {
        const g = await B.createGroup({ niveau: c.niveau, enseignant, ecole, annee: curYear });
        await saveChild({ ...c, classe: g }); setError(''); render(); toast('Groupe créé ✅');
      } catch (err) { setError(frError(err), 'create'); render(); }
    } else if (kind === 'joinClass') {
      const c = active();
      try {
        const g = await B.joinGroup(f.querySelector('#g-code').value);
        if (g.niveau !== c.niveau) throw new Error(`Ce groupe est en ${g.niveau}, alors que ${c.prenom} est en ${c.niveau}.`);
        await saveChild({ ...c, classe: g }); setError(''); render(); toast('Groupe rejoint ✅');
      } catch (err) { setError(frError(err), 'join'); render(); }
    }
  } catch (err) { S.busy = false; toast(frError(err)); render(); }
});

boot();
