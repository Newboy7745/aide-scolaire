import { CFG, configured, SHARE_URL, shareConfigured, TEACHER_DOMAIN, ADMIN_HASHES } from './firebase-config.js';
import { readFiles, textToHtml, analyse, aiReadAll, aiDate, canAi, findPour, stripLevels, isPdf, pdfToImages } from './import.js';
import { makeSerie, checkAnswer, showAnswer, seriesPour } from './exercises.js';
import { generate, genCount, genCountText } from './gen.js';
import { parseOp, poseUseful, buildModel, renderModel, readVals, answerFrom, complete } from './pose.js';
import { listDocs, putDoc, getDoc, delDoc, describeFile } from './docs.js';
import { NIVEAUX, SUBJECTS, AVATARS, anneeScolaire, anneesDisponibles, niveauSuivant, domainesPour } from './data.js';
import { createBackend, kidKey } from './backend.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  ready: false, user: null, profile: null, children: [], activeId: null,
  tab: 'home', subject: null, modal: null, error: '', errorFor: '', notice: '', busy: false,
  join: null, teachers: null, docs: null, play: null, contents: {}, rosters: {}, done: {}, dirGroups: null, yearOk: false, testMode: false, isAdmin: false, events: [], feed: [], mailOpen: false, needConfirm: false, mailEmail: '', mailPw: '', groups: {}, fbDown: false,
};
let B, FB, LB;
/* Historique de navigation : le bouton « Retour » de l'app et le geste retour du téléphone ramènent à la page précédente */
S.hist = [];
const navSnap = () => { const m = S.modal; return { tab: S.tab, subject: S.subject, hwView: S.hwView, calDay: S.calDay, calMonth: S.calMonth, scroll: window.scrollY, modal: m?.type === 'content' ? { id: m.item.id, canBack: !!m.canBack } : null }; };
function pushHist() { S.hist.push(navSnap()); try { history.pushState({ h: S.hist.length }, ''); } catch { /* sans gravité */ } }
function restoreNav(sn) {
  S.tab = sn.tab; S.subject = sn.subject; S.hwView = sn.hwView; S.calDay = sn.calDay; S.calMonth = sn.calMonth;
  const x = sn.modal && findContent(sn.modal.id);
  S.modal = x ? { type: 'content', item: x, pages: x.priv ? x.pages : null, pushed: S.hist.length > 0, canBack: sn.modal.canBack } : null;
  render(); requestAnimationFrame(() => window.scrollTo(0, sn.scroll || 0));
}
window.addEventListener('popstate', () => { if (S.play || !S.hist.length) return; if (S.modal && S.modal.type !== 'content') { S.modal = null; } restoreNav(S.hist.pop()); });
const goBack = () => { if (S.hist.length) { history.back(); return true; } return false; };
let deferredPrompt = null;

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (S.ready) render(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('Application installée ✅'); render(); });

function toast(msg) {
  $toast.textContent = msg; $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 4200);
}

const sortKids = (l) => [...l].sort((a, b) => NIVEAUX.indexOf(a.niveau) - NIVEAUX.indexOf(b.niveau) || String(a.prenom).localeCompare(String(b.prenom), 'fr', { sensitivity: 'base' }));
// Année scolaire choisie : l'année en cours se modifie, les années passées sont en lecture seule
const ro = () => S.year !== curYear;
// Enfants tels qu'ils étaient (niveau, classe) dans l'année choisie, triés par niveau puis par prénom
function kidsFor() {
  if (!ro()) return S.children;
  return sortKids(S.children.map((c) => { const h = (c.historique || []).find((x) => x.annee === S.year); return h ? { ...c, niveau: h.niveau, classe: h.classe || null, anneeScolaire: S.year, _ro: true } : null; }).filter(Boolean));
}
const active = () => { const L = kidsFor(); return L.find((c) => c.id === S.activeId) || L[0] || null; };
const curYear = anneeScolaire();
{ const y = localStorage.getItem('mc_year'); S.year = anneesDisponibles().includes(y) ? y : curYear; }
const fmt = (ts) => new Date(ts).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// « Papa », « Maman » ou ce que le parent a précisé
const isTeacherMail = () => !!S.user?.email && S.user.email.toLowerCase().endsWith(TEACHER_DOMAIN);
const isStaff = () => S.profile?.role === 'enseignant' || S.profile?.role === 'direction';
async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const roleLabel = (p) => (p?.role === 'enseignant' ? 'Enseignant(e)' : p?.role === 'direction' ? 'Direction' : p?.role === 'papa' ? 'Papa' : p?.role === 'maman' ? 'Maman'
  : (p?.roleAutre ? p.roleAutre.charAt(0).toUpperCase() + p.roleAutre.slice(1) : 'Parent'));
// Envoi du mail de confirmation : on garde l'heure du dernier envoi et l'erreur éventuelle, pour ne rien affirmer à tort
const vKey = () => 'mc_vsent_' + (S.user?.uid || '');
const lastSent = () => { try { return Number(localStorage.getItem(vKey())) || 0; } catch { return 0; } };
async function sendVerify() {
  S.vErr = ''; S.vBusy = true; render();
  try {
    await B.sendVerification();
    try { localStorage.setItem(vKey(), String(Date.now())); } catch { /* sans gravité */ }
    toast('Mail envoyé. Regardez aussi dans vos spams.');
  } catch (e) { S.vErr = frError(e); }
  S.vBusy = false; render();
}
// ---------- cloche : actions à faire + nouveautés (sans notification push) ----------
const seenAt = () => S.profile?.notifSeen || 0;
function alertList() {
  const out = [];
  if (needsVerify()) out.push({ id: 'verify', ic: '✉️', text: 'Confirmez votre adresse mail pour choisir la classe de votre enfant.', go: 'classe' });
  S.children.forEach((c) => {
    if (needsNom(c)) out.push({ id: 'nom-' + c.id, ic: '✏️', text: `Complétez le nom de famille de ${c.prenom}.`, go: 'profil', child: c.id });
    if (c.anneeScolaire !== curYear) out.push({ id: 'year-' + c.id, ic: '🎓', text: `Nouvelle année scolaire : ${c.prenom} change-t-il de niveau ?`, go: 'home', child: c.id });
    if (c.classe && !c.classe.pending) {
      (S.groups[c.classe.groupId]?.pending || []).forEach((p) => out.push({ id: 'req-' + p.uid, ic: '👥', text: `${p.label} demande à rejoindre la classe de ${c.prenom}.`, go: 'classe', child: c.id }));
    }
  });
  return out;
}
const newsList = () => [
  ...S.feed.filter((f) => f.authorUid !== S.user?.uid).map((f) => ({ id: 'f-' + f.id, ic: '📄', text: `Nouveau document : ${f.title} (${f.label})`, at: f.createdAt, go: 'home', doc: true })),
  ...S.events.map((e) => ({ id: 'e-' + e.id, ic: e.ic || '🔔', text: e.text, at: e.createdAt, go: e.go || 'classe' })),
].sort((a, b) => b.at - a.at);
const unreadNews = () => newsList().filter((n) => n.at > seenAt());
function badgeCounts() {
  const by = { home: 0, devoirs: 0, classe: 0, profil: 0 };
  const acts = alertList(); acts.forEach((a) => { by[a.go]++; });
  const un = unreadNews(); un.forEach((n) => { if (n.doc) by.home++; });
  return { by, total: acts.length + un.length };
}
function paintBadges() {
  const { by, total } = badgeCounts();
  document.querySelectorAll('.nav [data-a=tab]').forEach((b) => { const el = b.querySelector('.bell'); if (el) el.hidden = !by[b.dataset.id]; });
  const bb = document.querySelector('.bellbtn .badge'); if (bb) { bb.textContent = total; bb.hidden = !total; }
}
async function refreshAlerts() {
  if (!S.user || !S.ready || !S.profile) return;
  try {
    const gids = [...new Set(S.children.filter((c) => c.classe && !c.classe.pending).map((c) => c.classe.groupId))];
    await Promise.all(gids.map(async (gid) => {
      try { S.groups[gid] = { ...(S.groups[gid] || {}), pending: await B.listPending(gid) }; } catch { /* sans gravité */ }
    }));
    for (const c of S.children.filter((k) => k.classe?.pending)) { try { await checkPending(c, true); } catch { /* sans gravité */ } }
    S.feed = (await Promise.all(gids.map((gid) => B.listFeed(gid).catch(() => [])))).flat().sort((a, b) => b.createdAt - a.createdAt);
    S.events = await B.listNotifs().catch(() => []);
  } catch { /* sans gravité */ }
  paintBadges();
}
const fmtPrenom = (x) => String(x || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const fmtNom = (x) => String(x || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const plain = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/gi, '').toLowerCase();
const fmtInit = (x) => { x = String(x || '').trim(); return x ? x.charAt(0).toUpperCase() + x.slice(1).toLowerCase() : ''; };
const childTag = (c) => `${c.prenom}${c.initiale ? ' ' + fmtInit(c.initiale) + '.' : ''}`;
const childKeyOf = (c) => kidKey(c.prenom, c.initiale);
const labelFor = (c) => `${roleLabel(S.profile)} de ${childTag(c)}`; // seule mention visible des autres parents
const needsNom = (c) => fmtInit(c.initiale).length < 2;
const nextAvatar = () => AVATARS.find((a) => !S.children.some((k) => k.avatar === a)) || AVATARS[0];
const needsVerify = () => B.mode === 'firebase' && S.user && !S.user.verified;

// Compte direction : reconnu côté serveur (adresses listées dans config/roles), seulement si l'adresse est vérifiée et qu'aucun rôle n'est encore choisi
async function checkDirection() {
  if (S.profile?.role || !S.user?.verified || !isTeacherMail()) return;
  try { if (await B.isDirection()) { await B.saveProfile({ role: 'direction' }); S.profile = { ...S.profile, role: 'direction' }; } } catch { /* sans gravité */ }
}

/* ================================================================ démarrage */
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  LB = await createBackend(CFG, false);
  if (configured) {
    try { FB = await createBackend(CFG, true); } catch { FB = null; S.fbDown = true; }
  }
  localStorage.removeItem('mc_mode');
  S.testMode = localStorage.getItem('mc_test') === '1';
  B = S.testMode ? LB : (FB || LB);
  if (S.testMode) { LB.ensureSeed(); await LB.loginLocal(); }
  const handler = (which) => async (user) => {
    if (B !== which) return;
    S.user = user;
    S.isAdmin = false;
    if (user) {
      try {
        S.profile = await B.getProfile();
        S.children = sortKids(await B.listChildren());
      } catch (e) { toast('Lecture impossible : ' + frError(e)); S.children = []; S.profile = S.profile || {}; }
      try { S.isAdmin = !S.testMode && !!user.email && user.verified && ADMIN_HASHES.includes(await sha256(user.email.toLowerCase())); } catch { /* sans gravité */ }
      // Compte direction : reconnu côté serveur (liste d'adresses dans la base), jamais dans le code
      await checkDirection();
      const saved = localStorage.getItem('mc_active');
      S.activeId = S.children.find((c) => c.id === saved)?.id || S.children[0]?.id || null;
    } else { S.children = []; S.profile = null; S.activeId = null; S.groups = {}; S.yearOk = false; }
    S.ready = true; S.tab = 'home'; S.subject = null; S.modal = null; render(); refreshAlerts();
  };
  LB.onAuth(handler(LB));
  if (FB) FB.onAuth(handler(FB));
}

/* ================================================================== rendu */
function render() {
  if (!S.ready) return;
  if (!S.user) { $app.innerHTML = loginView(); return; }
  if (!S.profile?.role) { $app.innerHTML = roleView(); return; }
  if (isStaff()) { $app.innerHTML = S.profile.role === 'enseignant' && !S.profile.teacher ? teacherSetupView() : staffShell(); return; }
  if (ro() && !kidsFor().length) { $app.innerHTML = roEmptyView(); return; }
  if (!S.children.length) { $app.innerHTML = welcomeView(); return; }
  if (S.play) { $app.innerHTML = playView() + modalView(); (document.getElementById('pa') || document.querySelector('input.in[data-seq="1"]'))?.focus(); updateGuide(); return; }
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
/* ---------- mode enseignant et direction ---------- */
const LOGOUT_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>`;
function headBtns() {
  const tot = badgeCounts().total;
  return `<div class="topbtns"><button class="bellbtn" data-a="notifs" aria-label="Notifications">🔔<span class="badge" ${tot ? '' : 'hidden'}>${tot}</span></button>
    <button class="outbtn" data-a="logout" aria-label="Se déconnecter" title="Se déconnecter">${LOGOUT_SVG}</button></div>`;
}
function acctOptions() {
  const cur = LB.getAcct(); const groups = {};
  LB.listAccts().forEach((a) => { (groups[a.group] = groups[a.group] || []).push(a); });
  return Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((a) => `<option value="${a.id}" ${a.id === cur ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</optgroup>`).join('');
}
function testBanner() {
  return S.testMode ? `<div class="banner"><b>🧪 Mode test</b><p>Rien n'est enregistré en ligne ni chez les autres utilisateurs : tout reste sur cet appareil.</p>
    <label for="acct">Changer de profil</label><select id="acct" data-change="acct">${acctOptions()}</select></div>` : '';
}
function testSection() {
  if (S.testMode) {
    return `<div class="section-title">Mode test</div><div class="card">
      <button class="btn ghost" data-a="testReset">Remettre les données de test à zéro</button>
      <button class="btn danger" data-a="testOff">Quitter le mode test</button></div>`;
  }
  return S.isAdmin ? `<div class="section-title">Administrateur</div><div class="card"><p class="muted">Le mode test est un espace d'essai sur cet appareil : rien n'est enregistré en ligne.</p>
    <button class="btn" data-a="testOn">🧪 Ouvrir le mode test</button></div>` : '';
}

function teacherSetupView() {
  return `<div class="login"><img class="brand-logo" src="icon-v2-192.png" alt="" width="96" height="96">
    <h1 class="plain">Votre classe</h1><p class="tag">Mode enseignant : sans enfant, pour votre classe.</p>
    ${needsVerify() ? verifyBanner() : ''}
    <form class="card" data-form="teacherSetup">
      <label for="t-genre">Genre</label>
      <select id="t-genre"><option value="">–</option><option>Monsieur</option><option>Madame</option></select>
      <label for="t-nom">Nom de famille</label><input id="t-nom" maxlength="40" autocomplete="off">
      <label for="t-prenom">Prénom</label><input id="t-prenom" maxlength="40" autocomplete="off">
      <label>Niveaux présents dans votre classe</label>
      <div class="lvls">${NIVEAUX.map((n) => `<label><input type="checkbox" value="${n}"><span>${n}</span></label>`).join('')}</div>
      <p class="err" id="ts-err" hidden></p>
      <button class="btn" type="submit">Enregistrer ma classe</button></form>
    <button class="link" data-a="logout">Se déconnecter</button></div>`;
}

function staffShell() {
  const dir = S.profile.role === 'direction';
  const tabs = dir ? [['ecole', '🏫', 'École'], ['profil', '⚙️', 'Profil']] : [['classe', '👥', 'Ma classe'], ['matieres', '📚', 'Matières'], ['devoirs', '📝', 'Devoirs'], ['profil', '⚙️', 'Profil']];
  const tab = tabs.some((t) => t[0] === S.tab) ? S.tab : tabs[0][0];
  const t = S.profile.teacher;
  const sub = tab === 'matieres' && S.subject ? SUBJECTS.find((x) => x.id === S.subject) : null;
  const head = tab === 'profil' ? `<h1>Profil</h1><p class="sub">${esc(S.profile.prenom || S.user.email || '')}</p>`
    : dir ? '<h1>École</h1><p class="sub">Compte direction</p>'
    : sub ? `<button class="back" data-a="back">← Retour</button><h1>${sub.emoji} ${esc(sub.nom)}</h1><p class="sub">${esc(teacherName(t))}</p>`
    : tab === 'matieres' ? `<h1>Matières</h1><p class="sub">${esc(teacherName(t))} · ${esc(t.niveaux.join(', '))}</p>`
    : tab === 'devoirs' ? `<h1>Devoirs</h1><p class="sub">${esc(teacherName(t))}</p>`
    : `<h1>Ma classe</h1><p class="sub">${esc(teacherName(t))} · ${esc(t.niveaux.join(', '))}</p>`;
  const body = (tab === tabs[0][0] ? yearBar() : '') + (tab === 'profil' ? staffProfileView() : dir ? directionView() : tab === 'matieres' ? teacherMatieres() : tab === 'devoirs' ? teacherDevoirs() : teacherClasseView());
  const nav = tabs.map(([id, ic, lb]) => `<button class="${tab === id ? 'on' : ''}" data-a="tab" data-id="${id}"><span class="ic">${ic}</span>${lb}</button>`).join('');
  return `<header class="top">${headBtns()}${head}</header><main class="main">${testBanner()}${roBanner()}${needsVerify() ? verifyBanner() : ''}${body}</main><nav class="nav">${nav}</nav>${modalView()}`;
}

const teacherGroupList = () => Object.entries(S.profile?.teacherGroups || {}).filter(([k]) => k.startsWith(S.year + '_'))
  .map(([k, g]) => ({ gid: g.groupId, niveau: k.split('_')[1], code: g.code })).sort((a, b) => NIVEAUX.indexOf(a.niveau) - NIVEAUX.indexOf(b.niveau));

async function loadRoster(gid) {
  S.rosters = S.rosters || {};
  if (S.rosters[gid]) return;
  S.rosters[gid] = 'loading';
  try { S.rosters[gid] = await B.listRoster(gid); } catch { S.rosters[gid] = []; }
  render();
}
function rosterBlock(g) {
  if (!S.rosters || S.rosters[g.gid] === undefined) loadRoster(g.gid);
  const list = S.rosters && Array.isArray(S.rosters[g.gid]) ? S.rosters[g.gid] : null;
  return `<details class="card"><summary><b>${esc(g.title || 'Élèves de ' + g.niveau)}${list ? ' (' + list.length + ')' : ''}</b></summary>
    ${list ? (list.length ? `<ol class="roster">${list.map((k) => `<li>${esc(k.name)}</li>`).join('')}</ol>` : '<p class="muted">Aucun élève inscrit pour le moment.</p>') : '<p class="muted">Chargement…</p>'}
    <p class="hint">Les élèves apparaissent quand leur parent choisit votre nom, par ordre alphabétique (nom, puis prénom).</p></details>`;
}
function teacherMatieres() {
  const groups = teacherGroupList();
  if (!groups.length) return '<div class="card"><p class="muted">Ouvrez d\'abord votre classe dans l\'onglet « Ma classe ».</p></div>';
  const g = groups.find((x) => x.gid === S.tg) || groups[0];
  const chips = groups.length > 1 ? `<div class="chips">${groups.map((x) => `<button class="chip ${x.gid === g.gid ? 'on' : ''}" data-a="tgSwitch" data-id="${esc(x.gid)}">${esc(x.niveau)}</button>`).join('')}</div>` : '';
  if (S.contents[cKey(g.gid)] === undefined) loadContents(g.gid);
  const all = Array.isArray(S.contents[cKey(g.gid)]) ? S.contents[cKey(g.gid)] : [];
  if (!S.subject) {
    return `${chips}<div class="grid">${SUBJECTS.map((x) => { const n = all.filter((c) => c.matiere === x.id).length;
      return `<button class="subject" style="--c:${x.couleur}" data-a="openSubject" data-id="${x.id}"><span class="em">${x.emoji}</span><b>${esc(x.nom)}</b><span>${n} contenu${n > 1 ? 's' : ''}</span></button>`; }).join('')}</div>`;
  }
  const sub = SUBJECTS.find((x) => x.id === S.subject);
  const mine = all.filter((c) => c.matiere === sub.id);
  const doms = domainesPour(sub, g.niveau);
  return `${chips}<div class="section-title">Contenus de ${esc(g.niveau)}</div>
    ${mine.map(contentRow).join('') || '<div class="card"><p class="muted">Aucun contenu pour le moment.</p></div>'}
    ${importButton(`data-gid="${esc(g.gid)}" data-n="${esc(g.niveau)}" data-mat="${esc(sub.id)}" data-label="${esc(teacherName(S.profile.teacher))} (enseignant)"`)}
    <div class="section-title">Domaines de ${esc(g.niveau)}</div>
    ${doms.map((d) => { const n = mine.filter((x) => x.domaine === d.nom).length; return `<div class="card dom" style="--c:${sub.couleur}"><div class="dot"></div><div class="grow"><b>${esc(d.nom)}</b><p class="muted">${n ? n + ' contenu' + (n > 1 ? 's' : '') : 'Aucun contenu pour le moment'}</p></div><span class="badge">${n}</span></div>`; }).join('')}`;
}
function teacherDevoirs() {
  const groups = teacherGroupList();
  if (!groups.length) return '<div class="card"><p class="muted">Ouvrez d\'abord votre classe dans l\'onglet « Ma classe ».</p></div>';
  const g = groups.find((x) => x.gid === S.tg) || groups[0];
  const chips = groups.length > 1 ? `<div class="chips">${groups.map((x) => `<button class="chip ${x.gid === g.gid ? 'on' : ''}" data-a="tgSwitch" data-id="${esc(x.gid)}">${esc(x.niveau)}</button>`).join('')}</div>` : '';
  if (S.contents[cKey(g.gid)] === undefined) loadContents(g.gid);
  const all = (Array.isArray(S.contents[cKey(g.gid)]) ? S.contents[cKey(g.gid)] : []).filter(isHw);
  const today = todayISO();
  const next = all.filter((x) => !x.pour || x.pour >= today).sort(hwSort); const past = all.filter((x) => x.pour && x.pour < today).sort((a, b) => b.pour.localeCompare(a.pour));
  const attrs = `data-gid="${esc(g.gid)}" data-n="${esc(g.niveau)}" data-mat="francais" data-label="${esc(teacherName(S.profile.teacher))} (enseignant)"`;
  return `${chips}<div class="section-title">Devoirs et évaluations de ${esc(g.niveau)} (${next.length})</div>
    ${next.map((x) => hwRow(x, null)).join('') || '<div class="card"><p class="muted">Aucun devoir à venir.</p></div>'}
    ${past.length ? `<details class="card"><summary><b>Dates passées (${past.length})</b></summary>${past.map((x) => hwRow(x, null)).join('')}</details>` : ''}
    ${hwButtons(attrs)}
    <p class="hint">Choisissez toute la classe ou des élèves précis dans le formulaire.</p>`;
}

function teacherContents(g, n) {
  if (S.contents[cKey(g.groupId)] === undefined) loadContents(g.groupId);
  const list = Array.isArray(S.contents[cKey(g.groupId)]) ? S.contents[cKey(g.groupId)] : [];
  return `<div class="section-title">Contenus de la classe ${esc(n)}</div>${list.map(contentRow).join('') || '<p class="muted">Aucun contenu pour le moment.</p>'}
    ${importButton(`data-gid="${esc(g.groupId)}" data-n="${esc(n)}" data-mat="maths" data-label="${esc(teacherName(S.profile.teacher))} (enseignant)"`)}`;
}
function teacherClasseView() {
  const t = S.profile.teacher;
  return `${t.niveaux.map((n) => {
    const g = S.profile.teacherGroups?.[`${S.year}_${n}`];
    return g ? `<div class="card"><h3>Classe de ${esc(n)}</h3>
        <p class="hint">Les parents n'ont qu'à choisir votre nom dans l'application : rien à leur envoyer d'autre que le lien.</p>
        <button class="btn" data-a="teacherShare" data-n="${esc(n)}">📤 Envoyer le lien de l'application</button>
        ${rosterBlock({ gid: g.groupId, niveau: n })}
        ${teacherContents(g, n)}</div>`
      : `<div class="card"><h3>Classe de ${esc(n)}</h3><p class="muted">Pas encore ouverte pour l'année ${esc(S.year)}.</p>
        ${ro() ? '' : `<button class="btn" data-a="teacherOpen" data-n="${esc(n)}" ${needsVerify() ? 'disabled' : ''}>Ouvrir ma classe de ${esc(n)}</button>`}</div>`;
  }).join('')}
    ${NIVEAUX.some((n) => !t.niveaux.includes(n)) ? `<form class="card" data-form="teacherAdd"><h3>Ajouter une classe</h3>
      <p class="muted">Vous enseignez dans plusieurs classes ou plusieurs niveaux ? Ajoutez-les : chaque niveau a sa classe.</p>
      <div class="lvls">${NIVEAUX.filter((n) => !t.niveaux.includes(n)).map((n) => `<label><input type="checkbox" value="${n}"><span>${n}</span></label>`).join('')}</div>
      <p class="err" id="ta-err" hidden></p><button class="btn" type="submit">Ajouter</button></form>` : ''}`;
}

async function loadDirGroups() {
  S.dirGroups = S.dirGroups || {};
  const y = S.year;
  if (S.dirGroups[y] !== undefined) return;
  S.dirGroups[y] = 'loading';
  try { S.dirGroups[y] = (await B.listAllGroups(y)).filter((g) => g.niveau); } catch { S.dirGroups[y] = []; }
  render();
}
function directionView() {
  if (S.teachers === null) loadTeachers();
  S.dirGroups = S.dirGroups || {};
  if (S.dirGroups[S.year] === undefined) loadDirGroups();
  const gl = Array.isArray(S.dirGroups[S.year]) ? S.dirGroups[S.year] : null;
  const list = Array.isArray(S.teachers) ? S.teachers : [];
  const tName = (g) => { const t = list.find((x) => x.id === g.teacherId); return t ? `${teacherName(t)} ${t.prenom}` : (g.enseignant || ''); };
  const sorted = (gl || []).filter((g) => g.teacherId || g.enseignant).sort((a, b) => NIVEAUX.indexOf(String(a.niveau).split('-')[0]) - NIVEAUX.indexOf(String(b.niveau).split('-')[0]) || tName(a).localeCompare(tName(b), 'fr'));
  return `<div class="card soft"><b>Compte direction</b><p class="muted">Reconnu pour ${esc(S.user.email)} · année ${esc(S.year)}.</p></div>
    <div class="section-title">Classes ${esc(S.year)}</div>
    ${gl ? (sorted.length ? sorted.map((g) => rosterBlock({ gid: g.groupId, niveau: g.niveau, title: `${g.niveau} · ${tName(g)}` })).join('') : '<div class="card"><p class="muted">Aucune classe ouverte pour cette année.</p></div>') : '<div class="card"><p class="muted">Chargement…</p></div>'}
    <div class="section-title">Enseignants enregistrés</div>
    ${list.length ? list.map((t) => `<div class="card row"><div class="grow"><b>${esc(teacherName(t))} ${esc(t.prenom)}</b>
      <p class="muted">${esc((t.niveaux || []).join(', '))}${t.teacherUid ? ' · compte enseignant lié' : ''}</p></div></div>`).join('')
    : `<div class="card"><p class="muted">${Array.isArray(S.teachers) ? 'Aucun enseignant enregistré pour le moment.' : 'Chargement…'}</p></div>`}`;
}

function staffProfileView() {
  return `<div class="section-title" style="margin-top:4px">Moi</div>
    <div class="card row"><div class="grow"><b>${esc(roleLabel(S.profile))}</b><p class="muted">${esc(S.user.email || '')}</p></div></div>
    ${yearCard()}
    ${testSection()}
    <div class="section-title">Application</div>${installButton()}${shareButton()}
    <div class="section-title">Compte</div>
    <div class="card"><button class="btn ghost" data-a="logout">Se déconnecter</button></div>`;
}

/* ---------- année scolaire : première étape de la connexion ---------- */
function yearBar() {
  return `<div class="yearbar"><span class="yl">Année scolaire</span>
    <div class="ychips">${anneesDisponibles().map((y) => `<button type="button" class="ychip ${y === S.year ? 'on' : ''}" data-a="yearPick" data-y="${y}"><b>${esc(y)}</b><small>${y === curYear ? 'en cours' : 'consultation'}</small></button>`).join('')}</div></div>`;
}
function roBanner() {
  return ro() ? `<div class="banner"><b>📚 Année ${esc(S.year)}</b><p>Vous consultez une année passée : lecture seule.</p><button class="btn small" data-a="yearBack">Revenir à ${esc(curYear)}</button></div>` : '';
}
function roEmptyView() {
  return `<div class="login">${yearBar()}<h1 class="plain">Année ${esc(S.year)}</h1><div class="card empty"><div class="big">📚</div><p class="muted">Aucun enfant n'était enregistré cette année-là.</p>
    <button class="btn" data-a="yearBack">Revenir à ${esc(curYear)}</button></div><button class="link" data-a="logout">Se déconnecter</button></div>`;
}
function yearCard() {
  return `<div class="section-title">Année scolaire</div><div class="card row"><div class="grow"><b>${esc(S.year)}</b><p class="muted">${ro() ? 'Consultation seule' : 'En cours'}</p></div>
    ${anneesDisponibles().length > 1 ? '<button class="btn small" data-a="yearChange">Changer</button>' : ''}</div>`;
}

function loginView() {
  const local = !configured;
  return `<div class="login">
    <img class="brand-logo" src="icon-v2-192.png" alt="" width="132" height="132">
    <img class="wordmark" src="logo-texte.png" alt="Aide scolaire - École des Sablons">
    <p class="tag">Leçons, devoirs et exercices du CP au CM2,<br>avec un suivi pour chaque enfant.</p>
    ${local ? `<div class="card soft"><b>Mode test</b><p class="muted">Firebase n'est pas encore configuré : tout est gardé sur cet appareil. Les connexions Google et mail s'activeront après la configuration.</p></div>
      <button class="btn" data-a="local">Essayer l'application</button>` : ''}
    ${S.fbDown ? '' : `<button class="btn google" data-a="google">
      <svg width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 12-2.1 16-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
      Continuer avec Google</button>
      <p class="hint" style="text-align:center;margin:6px 0 0">Un seul clic, rien à créer. Vos enfants et leur historique se retrouvent sur tous vos appareils.</p>
    ${S.mailOpen ? mailForm() : `<button class="btn ghost" data-a="showmail">✉️ Continuer avec une autre adresse mail</button>`}`}
    ${S.error && !S.mailOpen ? `<p class="err">${esc(S.error)}</p>` : ''}
    <p class="sep">Gmail, Hotmail, Outlook, Yahoo… toutes les adresses fonctionnent.</p>
    ${S.fbDown ? `<p class="err">Connexion au service indisponible pour le moment (vérifiez internet).</p>
      <button class="btn" data-a="reload">Réessayer</button>` : ''}
    ${installButton()}
    ${shareButton()}
  </div>${modalView()}`;
}

function mailForm() {
  return `<form class="card" data-form="mail" style="margin-top:10px">
    <label for="m-email">Adresse mail</label>
    <input id="m-email" type="email" autocomplete="email" inputmode="email" required value="${esc(S.mailEmail)}" placeholder="Votre adresse mail">
    <p class="hint">🏫 <b>Enseignants</b> : le mode enseignant est réservé aux adresses se terminant par <b>${esc(TEACHER_DOMAIN)}</b>.</p>
    <p class="hint">🔑 <b>La première fois</b>, vous créez ici un mot de passe. Ce même mot de passe sera utilisé à chaque connexion, sur tous vos appareils. Ce n'est pas celui de votre messagerie.</p>
    <label for="m-pw">Mot de passe</label>
    <input id="m-pw" type="password" autocomplete="current-password" minlength="6" required placeholder="6 caractères minimum" value="${esc(S.mailPw || '')}">
    ${S.needConfirm ? `<label for="m-pw2">Confirmez le mot de passe</label>
      <input id="m-pw2" type="password" autocomplete="new-password" minlength="6" required>
      <p class="hint">Première connexion avec cette adresse : choisissez un mot de passe et confirmez-le, l'accès sera créé automatiquement. Si vous avez déjà utilisé cette adresse, vérifiez le mot de passe.</p>` : ''}
    ${S.notice ? `<p class="notice">📬 ${esc(S.notice)}</p>` : ''}
    ${S.error ? `<p class="err">${esc(S.error)}</p>` : ''}
    <button class="btn" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Connexion…' : 'Continuer'}</button>
    <button class="link" type="button" data-a="forgot">Mot de passe oublié ?</button>
  </form>`;
}

/* ---------- qui est le parent ---------- */
function roleForm(p, modal = false) {
  const r = p?.role || '';
  return `<form class="card" data-form="role">
    <div class="roles" style="grid-template-columns:repeat(${isTeacherMail() && S.user.verified ? 2 : 3},1fr)">${[['papa', '👨', 'Papa'], ['maman', '👩', 'Maman'], ['autre', '🧑', 'Autre'], ...(isTeacherMail() && S.user.verified ? [['enseignant', '🏫', 'Enseignant(e)']] : [])].map(([v, e, l]) =>
      `<label class="role"><input type="radio" name="role" value="${v}" ${r === v ? 'checked' : ''} required><span>${e}<b>${l}</b></span></label>`).join('')}</div>
    <label for="r-autre">Si « Autre » : précisez (grand-parent, tuteur…)</label>
    <input id="r-autre" maxlength="20" value="${esc(p?.roleAutre || '')}">
    <label for="r-prenom">Votre prénom (facultatif)</label>
    <input id="r-prenom" maxlength="30" autocomplete="off" value="${esc(p?.prenom || '')}">
    <p class="hint">Votre prénom s'affiche en haut de votre profil, à la place de l'adresse mail. Les autres parents ne le voient jamais.</p>
    ${isTeacherMail() ? '<p class="hint">🏫 Votre adresse permet le mode enseignant : sans enfant, pour ajouter du contenu à votre classe.</p>' : ''}
    <p class="hint">Papa, Maman ou Autre : cette mention n'est montrée qu'au premier parent inscrit pour le même enfant, avec le prénom de l'enfant et les 3 premières lettres de son nom. Jamais ailleurs.</p>
    ${S.error && S.errorFor === 'role' ? `<p class="err">${esc(S.error)}</p>` : ''}
    <button class="btn" type="submit">${modal ? 'Enregistrer' : 'Continuer'}</button>
    ${modal ? `<button class="btn ghost" type="button" data-a="closeModal">Annuler</button>` : ''}
  </form>`;
}
function roleView() {
  return `<div class="login">
    <img class="brand-logo" src="icon-v2-192.png" alt="" width="96" height="96">
    <h1 class="plain">Bienvenue !</h1>
    <p class="tag">Pour commencer : qui êtes-vous pour l'enfant ?</p>
    ${isTeacherMail() && needsVerify() ? verifyBanner() : ''}
    ${roleForm(S.profile)}
    <button class="link" data-a="logout">Se déconnecter</button>
  </div>`;
}

/* ---------- premier enfant ---------- */
function welcomeView() {
  return `<div class="login">
    <img class="brand-logo" src="icon-v2-192.png" alt="" width="96" height="96">
    <h1 class="plain">Votre enfant</h1>
    <p class="tag">Ajoutez votre premier enfant pour personnaliser l'application.</p>
    ${childForm(null, true)}
    <button class="link" data-a="logout">Se déconnecter</button>
  </div>`;
}

function childForm(c, first = false) {
  return `<form class="card" data-form="child" data-id="${esc(c?.id || '')}">
    <label for="c-prenom">Prénom de l'enfant</label>
    <input id="c-prenom" required maxlength="30" autocomplete="off" value="${esc(c?.prenom || '')}">
    <label for="c-init">3 premières lettres du nom de famille</label>
    <input id="c-init" required maxlength="3" autocomplete="off" style="text-transform:capitalize;max-width:110px" value="${esc(c?.initiale && c.initiale.length > 1 ? c.initiale : '')}">
    <p class="hint">Ces lettres servent à ne pas confondre deux enfants de même prénom. Elles ne sont montrées qu'au premier parent inscrit pour le même enfant, quand vous choisissez une classe déjà ouverte.</p>
    <label for="c-nom">Nom de famille complet (facultatif)</label>
    <input id="c-nom" maxlength="40" autocomplete="off" value="${esc(c?.nomComplet || '')}">
    <label for="c-niveau">Niveau scolaire (année ${curYear})</label>
    <select id="c-niveau"><option value="">–</option>${NIVEAUX.map((n) => `<option ${c?.niveau === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label>Avatar</label>
    <div class="avatars">${AVATARS.map((a) => `<label><input type="radio" name="avatar" value="${a}" ${((c?.avatar) || nextAvatar()) === a ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div>
    <p class="err" id="c-err" hidden></p>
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
    head = `<button class="back" data-a="back">← Retour</button><h1>📘 Leçons · ${sub.emoji} ${esc(sub.nom)}</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = subjectView(sub, c);
  } else if (S.tab === 'home') {
    head = `<h1>${hello} ${esc(c.prenom)} ${esc(c.avatar || '')}</h1><p class="sub">Leçons · ${esc(c.niveau)} · année ${esc(S.year)}</p>`;
    body = homeView(c);
  } else if (S.tab === 'exos' && S.subject) {
    const sub = SUBJECTS.find((s) => s.id === S.subject);
    head = `<button class="back" data-a="back">← Retour</button><h1>✏️ Exercices · ${sub.emoji} ${esc(sub.nom)}</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = exosSubjectView(sub, c);
  } else if (S.tab === 'exos') {
    head = `<h1>Exercices</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)} · choisis une matière</p>`;
    body = exosView(c);
  } else if (S.tab === 'devoirs') {
    head = `<h1>Devoirs</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = devoirsView();
  } else if (S.tab === 'classe') {
    head = `<h1>Ma classe</h1><p class="sub">${esc(c.prenom)} · ${esc(c.niveau)}</p>`;
    body = classeView(c);
  } else {
    head = `<h1>Profil</h1><p class="sub">${esc(S.profile?.prenom || S.user.email || 'Mode test')}</p>`;
    body = profilView();
  }
  const chips = S.children.length > 1 || S.tab !== 'profil'
    ? `<div class="chips">${S.children.map((k) => `<button class="chip ${k.id === c.id ? 'on' : ''}" data-a="switch" data-id="${k.id}">${esc(k.avatar || '🙂')} ${esc(k.prenom)}</button>`).join('')}</div>` : '';
  const nav = [['home', '📘', 'Leçons'], ['exos', '✏️', 'Exercices'], ['devoirs', '📝', 'Devoirs'], ['classe', '👥', 'Classe'], ['profil', '⚙️', 'Profil']]
    .map(([id, ic, lb]) => `<button class="${S.tab === id ? 'on' : ''}" data-a="tab" data-id="${id}"><span class="ic">${ic}</span><span class="bell" ${badgeCounts().by[id] ? '' : 'hidden'}>🔔</span>${lb}</button>`).join('');
  return `<header class="top">${headBtns()}${head}${S.tab === 'profil' ? '' : chips}</header>
    <main class="main">${testBanner()}${roBanner()}${body}</main><nav class="nav">${nav}</nav>${modalView()}`;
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
  const hw = contentsFor(c, classGid(c)).filter((x) => isHw(x) && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau)) && !faitsOf(c)[x.id]);
  return `${yearBar()}${yearBanner(c)}
    <div class="card soft"><h3>📝 Devoirs</h3>${hw.length ? `<p class="muted">${hw.length} devoir${hw.length > 1 ? 's' : ''} ou évaluation${hw.length > 1 ? 's' : ''} à faire.</p><button class="btn small" data-a="tab" data-id="devoirs">Voir les devoirs</button>` : '<p class="muted">Rien à faire pour le moment 🎉</p>'}</div>
    <div class="section-title">Mes leçons par matière</div>
    <div class="grid">${SUBJECTS.map((s) => { const n = lessonsOf(c, s.id).length; return `<button class="subject" style="--c:${s.couleur}" data-a="openSubject" data-id="${s.id}">
      <span class="em">${s.emoji}</span><b>${esc(s.nom)}</b><span>${n} leçon${n > 1 ? 's' : ''}</span></button>`; }).join('')}</div>`;
}
const lessonsOf = (c, subId) => contentsFor(c, classGid(c)).filter((x) => x.matiere === subId && !isHw(x) && x.kind !== 'exercices' && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau)));
const sheetsOf = (c, subId) => contentsFor(c, classGid(c)).filter((x) => x.matiere === subId && !isHw(x) && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau)));

// Onglet Exercices : d'abord la matière, puis la leçon concernée
function exosView(c) {
  return `${yearBar()}<div class="grid">${SUBJECTS.map((s) => { const n = sheetsOf(c, s.id).length + (s.id === 'maths' ? seriesPour(c.niveau).length : 0);
    return `<button class="subject" style="--c:${s.couleur}" data-a="openSubject" data-id="${s.id}"><span class="em">${s.emoji}</span><b>${esc(s.nom)}</b><span>${n ? n + ' série' + (n > 1 ? 's' : '') + ' possible' + (n > 1 ? 's' : '') : 'à venir'}</span></button>`; }).join('')}</div>
    <p class="hint">Les exercices sont créés automatiquement à partir des leçons de la classe. Ajoute une leçon dans l'onglet Leçons pour en avoir davantage.</p>`;
}
const srcButtons = (attrs) => `<div class="srcbtns">
  <label class="btn soft filebtn">📁 Fichier<input class="impfile" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" multiple hidden ${attrs}></label>
  <label class="btn soft filebtn">🖼️ Galerie<input class="impfile" type="file" accept="image/*" multiple hidden ${attrs}></label>
  <label class="btn soft filebtn">📷 Photo<input class="impfile" type="file" accept="image/*" capture="environment" hidden ${attrs}></label></div>`;
function evalGenerator(sub, c, lessons) {
  if (ro()) return '';
  const gid = classGid(c); const base = gid ? `data-gid="${esc(gid)}" data-n="${esc(c.niveau)}" data-mat="${esc(sub.id)}" data-label="${esc(labelFor(c))}" data-kind="eval"` : '';
  const ok = lessons.filter((x) => genCount(x) >= 3);
  const opts = (ok.length > 1 ? `<option value="sub:${esc(sub.id)}">Toutes mes leçons de ${esc(sub.nom.toLowerCase())}</option>` : '') + ok.map((x) => `<option value="id:${esc(x.id)}">${esc(x.title)}</option>`).join('');
  const mine = contentsFor(c, gid).filter((x) => x.kind === 'eval' && x.matiere === sub.id && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau)) && genCountText(genTextOf(x, c)) >= 3);
  return `<div class="card evgen"><h3>📝 Générateur d'évaluation</h3><p class="muted">${esc(sub.nom)} · ${esc(c.niveau)}</p>
    <p class="secttl">1 · À partir d'une leçon</p>
    ${ok.length ? `<select id="evsrc" aria-label="Leçon">${opts}</select><button class="btn" data-a="evStart" style="margin-top:8px">🎯 Créer l'évaluation</button>` : '<p class="muted">Ajoute d\'abord une leçon dans l\'onglet Leçons.</p>'}
    <p class="secttl">2 · Une évaluation vierge</p>${base ? srcButtons(base + ' data-blank="0"') : '<p class="muted">Choisis d\'abord la classe (onglet Classe).</p>'}
    <p class="secttl">3 · Une évaluation déjà remplie</p>${base ? `<p class="muted">L'écriture de l'enfant est retirée : tu peux la refaire.</p>${srcButtons(base + ' data-blank="1"')}` : ''}
    ${mine.length ? `<p class="secttl">Mes évaluations</p>${mine.map((x) => `<div class="card row"><div class="grow"><b>${esc(x.title)}</b></div><button class="btn small" data-a="genStart" ${genData(x, c)} data-mode="eval">🎯 Refaire</button></div>`).join('')}` : ''}</div>`;
}
function exosSubjectView(sub, c) {
  const sheets = sheetsOf(c, sub.id);
  const all = lessonsOf(c, sub.id);
  const lines = sheets.map((x) => { const n = genCount(x); const [, ic] = kindOf(x.kind);
    return `<div class="card"><div class="hwt"><span class="ic">${ic}</span><b>${esc(x.title)}</b></div><div class="meta"><span class="pill">Leçon · ${esc(sub.nom)}</span>${x.domaine ? `<span class="pill">${esc(x.domaine)}</span>` : ''}</div>
      ${n >= 3 ? genButtons(`data-id="${esc(x.id)}"`, n) : '<p class="hint">Pas assez de matière dans cette leçon pour créer des questions.</p>'}</div>`; }).join('');
  return `${evalGenerator(sub, c, all)}${sub.id === 'maths' ? exercisesBlock(c) : ''}
    <div class="section-title">Créés à partir de mes leçons de ${esc(sub.nom.toLowerCase())}</div>
    ${all.length > 1 ? `<div class="card"><b>📚 Toutes mes leçons de ${esc(sub.nom.toLowerCase())}</b><p class="muted">Un mélange de toutes les leçons.</p>${genButtons(`data-sub="${esc(sub.id)}"`, genCountText(subjectText(c, sub.id)))}</div>` : ''}
    ${lines || `<div class="card"><p class="muted">Aucune leçon de ${esc(sub.nom.toLowerCase())} pour ${esc(c.niveau)} pour le moment. Ajoute-en une dans l'onglet Leçons : les exercices seront créés tout seuls.</p></div>`}`;
}

function progOf(c, id) { return (c.progress || {})[id] || null; }
function exercisesBlock(c) {
  if (ro()) return '';
  return `<div class="section-title">Exercices de calcul</div>${seriesPour(c.niveau).map((x) => {
    const p = progOf(c, x.id); const n = 10;
    const state = p && !p.done && p.niveau === c.niveau && p.answers?.length ? `Reprendre ${p.answers.length + 1}/${n}` : 'Commencer';
    const best = p?.best != null ? ` · meilleur score ${p.best}/${n}` : '';
    return `<div class="card row"><div class="avatar">${x.ic}</div><div class="grow"><b>${esc(x.nom)}</b><p class="muted">10 questions${best}</p></div>
      <button class="btn small" data-a="playStart" data-id="${x.id}">${state}</button></div>`;
  }).join('')}`;
}
function docsBlock(c) {
  if (ro()) return '';
  if (S.docs === null) loadDocs();
  const list = Array.isArray(S.docs) ? S.docs.filter((d) => d.blob && d.niveau === c.niveau) : [];
  return `<div class="section-title">PDF gardés tels quels (privés, sur cet appareil)</div>
    ${list.map((d) => `<div class="card row"><div class="avatar">📄</div><div class="grow"><b>${esc(d.title)}</b>
        <p class="muted">${Math.round(d.size / 1024)} Ko${d.done ? ' · ✅ fait' : ''}</p></div>
      <div class="docbtns"><button class="btn small" data-a="docOpen" data-id="${esc(d.id)}">Ouvrir</button>
      <button class="btn small ghost" data-a="docDone" data-id="${esc(d.id)}">${d.done ? 'À refaire' : 'Fait ✔'}</button>
      <button class="btn small ghost" data-a="docDel" data-id="${esc(d.id)}" aria-label="Retirer de cet appareil">🗑</button></div></div>`).join('')}
    ${Array.isArray(S.docs) && !list.length ? '<div class="card"><p class="muted">Aucun document pour le moment.</p></div>' : ''}
    <label class="btn soft filebtn">📎 Garder un PDF tel quel<input id="docfile" type="file" accept="application/pdf,.pdf" multiple hidden></label>
    <p class="hint">Vos PDF restent sur cet appareil : ils ne sont ni envoyés en ligne, ni montrés aux autres parents.</p>`;
}
function subjectView(sub, c) {
  const doms = domainesPour(sub, c.niveau);
  const all = lessonsOf(c, sub.id);
  return `${contentsBlock(sub, c)}${sub.id === 'maths' ? docsBlock(c) : ''}<div class="section-title">Domaines de ${esc(c.niveau)}</div>
    ${doms.map((d) => { const n = all.filter((x) => x.domaine === d.nom).length; return `<div class="card dom" style="--c:${sub.couleur}"><div class="dot"></div><div class="grow"><b>${esc(d.nom)}</b><p class="muted">${n ? n + ' contenu' + (n > 1 ? 's' : '') : 'Aucun contenu pour le moment'}</p></div><span class="badge">${n}</span></div>`; }).join('')}`;
}

async function loadDocs() {
  if (S.docs === 'loading') return;
  S.docs = 'loading';
  try { S.docs = await listDocs(S.user.uid); } catch { S.docs = []; }
  if (!S.play) render();
}


/* ---------- contenus de la classe : PDF, photos ou texte mis en forme, partagés ---------- */
const KINDS = [['lecon', '📘', 'Leçon'], ['exercices', '✏️', 'Exercices'], ['devoir', '📝', 'Devoir'], ['eval', '🎯', 'Évaluation'], ['autre', '📄', 'Autre']];
const kindOf = (k) => KINDS.find((x) => x[0] === k) || KINDS[4];
const classGid = (c) => (c?.classe && !c.classe.pending ? c.classe.groupId : null);
let IMP = null;

const cKey = (gid, key) => `${gid}|${key || ''}`;
const dropContents = (gid) => { Object.keys(S.contents).filter((k) => k.startsWith(gid + '|')).forEach((k) => delete S.contents[k]); };
async function loadContents(gid, key) {
  const ck = cKey(gid, key);
  if (S.contents[ck] === 'loading') return;
  S.contents[ck] = 'loading';
  try { S.contents[ck] = await B.listContents(gid, key || ''); } catch { S.contents[ck] = []; }
  if (!S.play && S.modal?.type !== 'import') render();
}
function contentsFor(c, gid) {
  const ck = cKey(gid, childKeyOf(c));
  if (gid && S.contents[ck] === undefined) loadContents(gid, childKeyOf(c));
  if (S.docs === null) loadDocs();
  const shared = gid && Array.isArray(S.contents[ck]) ? S.contents[ck] : [];
  const priv = Array.isArray(S.docs) ? S.docs.filter((d) => d.type === 'texte') : [];
  return [...shared, ...priv];
}
function contentRow(x) {
  const [, ic, lb] = kindOf(x.kind);
  const who = x.priv ? '🔒 privé' : x.aud === 'kids' ? '👨‍👩‍👧 ' + (x.kidLabels ? esc(x.kidLabels.join(', ')) : 'votre famille') : x.fromTeacher ? 'Enseignant(e)' : '';
  const pills = [`<span class="pill">${lb}</span>`, (x.niveaux || []).length ? `<span class="pill">${esc(x.niveaux.join(' · '))}</span>` : '', x.domaine ? `<span class="pill">${esc(x.domaine)}</span>` : '',
    x.pour ? `<span class="pill gold">Pour ${esc(fmtShort(x.pour))}</span>` : '', who ? `<span class="pill ok">${who}</span>` : ''].join('');
  return `<div class="card hw" data-a="contentOpen" data-id="${esc(x.id)}"><div class="hwt"><span class="ic">${ic}</span><b>${esc(x.title)}</b></div>
    <div class="meta">${pills}</div>${x.precision ? `<p class="prec">${esc(x.precision)}</p>` : ''}</div>`;
}
function importButton(attrs, label = 'Ajouter un contenu') {
  if (ro()) return '';
  return `<p class="hint" style="margin:12px 0 0"><b>${label}</b> : choisissez d'où vient le document.</p>
    <div class="srcbtns">
      <label class="btn soft filebtn">📁 Fichiers<input class="impfile" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" multiple hidden ${attrs}></label>
      <label class="btn soft filebtn">🖼️ Galerie<input class="impfile" type="file" accept="image/*" multiple hidden ${attrs}></label>
      <label class="btn soft filebtn">📷 Photo<input class="impfile" type="file" accept="image/*" capture="environment" hidden ${attrs}></label>
    </div>
    <p class="hint">Plusieurs photos ou pages choisies ensemble forment un seul contenu. L'application lit le texte et le met en forme ; vous relisez avant d'enregistrer.</p>`;
}
function contentsBlock(sub, c) {
  const gid = classGid(c);
  const all = contentsFor(c, gid).filter((x) => x.matiere === sub.id && !isHw(x));
  const mine = all.filter((x) => !(x.niveaux || []).length || x.niveaux.includes(c.niveau));
  const others = all.filter((x) => !mine.includes(x));
  return `<div class="section-title">Leçons de la classe</div>
    ${mine.map(contentRow).join('') || '<div class="card"><p class="muted">Aucune leçon de ' + esc(sub.nom.toLowerCase()) + ' pour ' + esc(c.niveau) + ' pour le moment.</p></div>'}
    ${others.length ? `<details class="card"><summary><b>Autres niveaux (${others.length})</b></summary>${others.map(contentRow).join('')}</details>` : ''}
    ${gid ? importButton(`data-gid="${esc(gid)}" data-n="${esc(c.niveau)}" data-mat="${esc(sub.id)}" data-label="${esc(labelFor(c))}"`) : '<p class="hint">Choisissez d\'abord la classe de l\'enfant (onglet Classe) pour ajouter des contenus.</p>'}`;
}
const ownKids = (gid) => S.children.filter((k) => k.classe && !k.classe.pending && k.classe.groupId === gid);
function destBlock() {
  const v = IMP.vals; const mine = ownKids(IMP.ctx.gid);
  return `<label>Qui peut le voir ?</label>
    <label class="chk"><input type="radio" name="dest" value="classe" ${v.dest === 'classe' ? 'checked' : ''}> Toute la classe</label>
    ${mine.length ? `<label class="chk"><input type="radio" name="dest" value="kids" ${v.dest === 'kids' ? 'checked' : ''}> La famille de ${mine.length === 1 ? esc(mine[0].prenom) : 'mes enfants'} (vous et l'autre parent)</label>
    <div id="i-kids-wrap" ${v.dest === 'kids' && mine.length > 1 ? '' : 'hidden'}>
      ${mine.length > 1 ? mine.map((k) => `<label class="chk"><input type="checkbox" name="kidown" value="${esc(k.id)}" ${v.kidsOwn.includes(k.id) ? 'checked' : ''}> ${esc(k.prenom)}</label>`).join('') : ''}</div>
    <p class="hint" id="i-kids-hint" ${v.dest === 'kids' ? '' : 'hidden'}>Vous et l'autre parent de l'enfant verrez ce contenu, personne d'autre.</p>` : ''}`;
}
// Enseignant(e) : ses classes, et la liste de ses élèves (par niveau puis ordre alphabétique) pour cocher ceux qui sont concernés
function teacherDest() {
  const v = IMP.vals; const roster = IMP.roster || [];
  return `<label>Pour qui ?</label>
    ${IMP.ctx.groups.map((g) => `<label class="chk"><input type="checkbox" name="tgrp" value="${esc(g.gid)}" ${v.groupsAll.includes(g.gid) ? 'checked' : ''}> Toute la classe de ${esc(g.niveau)}</label>`).join('')}
    <details class="card" ${v.pick.length ? 'open' : ''}><summary><b>Élèves précis</b></summary>
      ${roster.map((r) => `<div class="section-title">${esc(r.niveau)}</div>${r.kids.length ? r.kids.map((k) => `<label class="chk"><input type="checkbox" name="tkid" value="${esc(r.gid + '|' + k.key)}" ${v.pick.includes(r.gid + '|' + k.key) ? 'checked' : ''}> ${esc(k.name)}</label>`).join('') : '<p class="muted">Aucun élève inscrit pour le moment.</p>'}`).join('') || '<p class="muted">Aucun élève pour le moment.</p>'}
      <p class="hint">Les parents de chaque élève coché (les deux parents) verront ce contenu, personne d'autre.</p></details>`;
}
const lessonPool = () => { const c = active(); if (!c || !IMP || IMP.ctx.teacher) return []; return contentsFor(c, classGid(c)).filter((k) => !isHw(k) && !k.priv); };
function importForm() {
  const v = IMP.vals; const ctx = IMP.ctx;
  const top = Math.max(NIVEAUX.indexOf(ctx.niveau), ...v.niveaux.map((n) => NIVEAUX.indexOf(n)));
  const sub = SUBJECTS.find((x) => x.id === v.matiere) || SUBJECTS[0];
  const doms = domainesPour(sub, NIVEAUX[Math.max(0, top)]);
  return `<h2>${IMP.write ? 'Écrire un devoir' : 'Relire et ranger'}</h2>
    ${IMP.info ? `<p class="hint">${esc(IMP.info)}</p>` : ''}
    ${IMP.notes.length ? `<p class="err">${esc(IMP.notes.join(' '))} Vous pouvez écrire ou coller le texte vous-même.</p>` : ''}
    <form data-form="importSave">
      <label for="i-title">Titre</label><input id="i-title" maxlength="120" value="${esc(v.title)}">
      <label for="i-kind">Type</label><select id="i-kind">${KINDS.map(([k, , l]) => `<option value="${k}" ${v.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div id="i-pour-wrap" ${isHw(v) ? '' : 'hidden'}><label for="i-pour">Pour le (facultatif)</label><input type="date" id="i-pour" value="${esc(v.pour || '')}"></div>
      <div id="i-liens-wrap" ${isHw(v) && lessonPool().length ? '' : 'hidden'}><label>Leçon(s) à réviser (facultatif)</label>
        <div class="lvls">${lessonPool().map((k) => `<label class="chk"><input type="checkbox" name="lien" value="${esc(k.id)}" ${(v.liens || []).includes(k.id) ? 'checked' : ''}> ${esc(k.title)}</label>`).join('')}</div>
        <p class="hint">Sinon, l'application relie toute seule les leçons citées dans le devoir.</p></div>
      <label for="i-mat">Matière</label><select id="i-mat">${SUBJECTS.map((x) => `<option value="${x.id}" ${v.matiere === x.id ? 'selected' : ''}>${esc(x.nom)}</option>`).join('')}</select>
      <label for="i-dom">Domaine</label><select id="i-dom"><option value="">–</option>${doms.map((d) => `<option ${v.domaine === d.nom ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select>
      <label>Niveaux concernés</label>
      <div class="lvls">${NIVEAUX.map((n) => `<label><input type="checkbox" value="${n}" ${v.niveaux.includes(n) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <p class="hint">Dans une classe à plusieurs niveaux, cela permet à chaque enfant de retrouver ce qui le concerne.</p>
      <label for="i-prec">Précision sur la partie concernée (facultatif)</label><input id="i-prec" maxlength="160" value="${esc(v.precision)}">
      <p class="hint">Si le document ne concerne qu'une partie des niveaux cochés, précisez laquelle.</p>
      <label for="i-text">${IMP.write ? 'Texte du devoir (vous pouvez copier-coller le cahier de textes)' : 'Texte (relisez et corrigez si besoin)'}</label><textarea id="i-text" rows="12">${esc(v.text)}</textarea>
      ${IMP.pages.length ? `<label class="chk"><input type="checkbox" id="i-pages" ${v.withPages ? 'checked' : ''}> Joindre les aperçus des pages (${IMP.pages.length}), utile pour les figures</label>` : ''}
      ${IMP.ctx.teacher ? teacherDest() : IMP.ctx.gid ? destBlock() : ''}
      <p class="err" id="i-err" hidden></p>
      <button class="btn" type="submit">Enregistrer</button>
      <button class="btn ghost" type="button" data-a="closeModal">Annuler</button>
    </form>`;
}
function collectImport(f) {
  const v = IMP.vals; const q = (x) => f.querySelector(x);
  v.title = q('#i-title').value.trim(); v.kind = q('#i-kind').value; v.matiere = q('#i-mat').value; v.domaine = q('#i-dom').value;
  v.niveaux = [...f.querySelectorAll('.lvls input:checked')].map((x) => x.value); v.precision = q('#i-prec').value.trim(); v.text = q('#i-text').value;
  v.liens = [...f.querySelectorAll('input[name=lien]:checked')].map((x) => x.value); v.pour = q('#i-pour')?.value || ''; v.withPages = !!q('#i-pages')?.checked; v.dest = q('input[name=dest]:checked')?.value || (IMP.ctx.gid ? 'classe' : 'moi');
  v.kidsOwn = [...f.querySelectorAll('input[name=kidown]:checked')].map((x) => x.value);
  if (IMP.ctx.teacher) { v.groupsAll = [...f.querySelectorAll('input[name=tgrp]:checked')].map((x) => x.value); v.pick = [...f.querySelectorAll('input[name=tkid]:checked')].map((x) => x.value); }
}
function fillDomaines(f) {
  collectImport(f);
  const v = IMP.vals; const top = Math.max(NIVEAUX.indexOf(IMP.ctx.niveau), ...v.niveaux.map((n) => NIVEAUX.indexOf(n)));
  const sub = SUBJECTS.find((x) => x.id === v.matiere) || SUBJECTS[0];
  const keep = domainesPour(sub, NIVEAUX[Math.max(0, top)]).some((d) => d.nom === v.domaine) ? v.domaine : '';
  f.querySelector('#i-dom').innerHTML = `<option value="">–</option>${domainesPour(sub, NIVEAUX[Math.max(0, top)]).map((d) => `<option ${keep === d.nom ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}`;
}
const rosterJob = (ctx) => ctx.teacher ? Promise.all(ctx.groups.map(async (g) => ({ gid: g.gid, niveau: g.niveau, kids: await B.listRoster(g.gid).catch(() => []) }))) : Promise.resolve([]);
async function startWrite(ctx) {
  IMP = { ctx, write: true, pages: [], notes: [], roster: [], vals: { title: '', kind: 'devoir', pour: '', matiere: ctx.matiere || 'francais', domaine: '', niveaux: [ctx.niveau], precision: '', text: '', withPages: false, dest: 'classe', kidsOwn: [], groupsAll: ctx.gid ? [ctx.gid] : [], pick: [] } };
  S.modal = { type: 'import', stage: 'review' }; render();
  const r = await rosterJob(ctx); if (IMP && IMP.write) { IMP.roster = r; if (S.modal?.type === 'import') { const f = document.querySelector('form[data-form=importSave]'); if (f) collectImport(f); render(); } }
}
function importCtx(d) {
  const teacher = S.profile?.role === 'enseignant';
  const groups = teacher ? teacherGroupList().map((g) => ({ gid: g.gid, niveau: g.niveau })) : [];
  return { gid: d.gid || '', niveau: d.n, matiere: d.mat || 'maths', label: d.label || '', kind: d.kind || '', blank: d.blank === '1', teacher, groups };
}
async function startImport(files, ctx) {
  if (!files.length) return;
  IMP = { ctx, vals: null, pages: [], notes: [], roster: [] };
  S.modal = { type: 'import', stage: 'read' }; render();
  const rJob = rosterJob(ctx);
  let r = { text: '', pages: [], notes: [] }; let ai = null;
  if (!canAi(files)) IMP.info = 'Lecture avancée non utilisée : elle ne lit que les photos et PDF (8 fichiers au plus). Lecture de secours utilisée.';
  else {
    try {
      const step = (m) => { const e = document.getElementById('imp-step'); if (e) e.textContent = m; };
      const imgs = []; for (const f of files) { if (isPdf(f)) imgs.push(...(await pdfToImages(f, { onStep: step })).images); else imgs.push(f); }
      ai = await aiReadAll(imgs, SUBJECTS.map((x) => x.id), { blank: ctx.blank, onStep: step }); r = { text: ai.text, pages: ai.pages, notes: [] }; }
    catch (e) { console.warn('Gemini indisponible', e); IMP.info = `Lecture avancée indisponible (${String(e.code || e.message || 'erreur').slice(0, 90)}) : lecture de secours utilisée.`; }
  }
  if (!ai) try {
    r = await readFiles(files, {
      onStep: (m) => { const e = document.getElementById('imp-step'); if (e) e.textContent = m; },
      onPct: (p) => { const e = document.getElementById('imp-pct'); if (e) e.textContent = p + ' %'; },
    });
  } catch (e) { r.notes = ['Lecture impossible : ' + (e.message || 'erreur') + '.']; }
  if (S.modal?.type !== 'import' || !IMP) return;
  IMP.roster = await rJob;
  let locLevels = [];
  if (!ai) { locLevels = r.levels || []; r.text = stripLevels(r.text); if (ctx.blank) IMP.info = (IMP.info ? IMP.info + ' ' : '') + 'Avec la lecture de secours, l’écriture de l’enfant ne peut pas être retirée seule : supprimez ses réponses dans le texte avant d’enregistrer.'; }
  const head = ai?.titre || r.text.split('\n').find((l) => l.startsWith('## '))?.slice(3);
  if (!ai) { const pt = findPour(r.pourText || '', true); if (pt) r.pour = pt; }
  if (ai && !ai.pour) {
    ai.pour = findPour(ai.pourTexte, true) || findPour(ai.text);
    if (!ai.pour) { try { ai.pour = findPour(await aiDate(ai), true); } catch { /* sans gravité */ } }
  }
  const labelOnly = (t) => /^((CP|CE[12]|CM[12])[\s,/&-]*)+$/i.test(String(t || '').trim());
  if (ai && labelOnly(ai.titre)) ai.titre = '';
  const an = ai ? { pour: ai.pour, kind: ai.kind || (ai.pour ? 'devoir' : ''), matiere: ai.matiere, genericName: !ai.titre } : analyse(r.text, files[0].name);
  if (!ai && r.pour) an.pour = r.pour;
  if (!ai && an.pour && !an.kind) an.kind = 'devoir';
  if (ai) IMP.info = '✨ Lu avec Gemini. Relisez avant d’enregistrer : une erreur reste possible.';
  const guess = ctx.kind || an.kind || (/exercice|calcul|compl[eè]te|probl[eè]me/i.test(r.text) ? 'exercices' : /devoir/i.test(r.text) ? 'devoir' : 'lecon');
  const sentence = (t) => { const L = t.replace(/[^\p{L}]/gu, ''); return L && L === L.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t; };
  const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const title = guess === 'devoir' && an.pour ? `Devoirs du ${new Date(an.pour + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}`
    : sentence(head || (an.genericName ? (guess === 'devoir' ? 'Devoirs' : 'Document') + ' du ' + today : files[0].name.replace(/\.[a-z0-9]+$/i, '').replace(/^[0-9a-f]{8}-/i, '').replace(/[_-]+/g, ' '))).slice(0, 100);
  IMP.pages = r.pages; IMP.notes = r.notes;
  IMP.vals = { title, kind: guess, pour: an.pour || '', matiere: (ctx.kind === 'devoir' || !ctx.matiere) && an.matiere ? an.matiere : (ctx.matiere || 'maths'), domaine: '', niveaux: (ai?.niveaux?.length ? ai.niveaux : locLevels).includes(ctx.niveau) ? (ai?.niveaux?.length ? ai.niveaux : locLevels) : [ctx.niveau], precision: '', text: r.text, withPages: r.pages.length > 0 && r.pages.length <= 12, dest: 'classe', kidsOwn: [], groupsAll: ctx.gid ? [ctx.gid] : [], pick: [] };
  S.modal = { type: 'import', stage: 'review' }; render();
}
async function saveImport() {
  const v = IMP.vals; const ctx = IMP.ctx; const pages = v.withPages ? IMP.pages : [];
  const item = { title: v.title.slice(0, 120), kind: v.kind, matiere: v.matiere, domaine: v.domaine, niveaux: v.niveaux, precision: v.precision.slice(0, 160), pour: (v.kind === 'devoir' || v.kind === 'eval') ? v.pour : '', liens: (v.kind === 'devoir' || v.kind === 'eval') ? (v.liens || []).slice(0, 10) : [], text: v.text.slice(0, 59000), fromTeacher: isStaff() };
  const ownSel = () => { const own = ownKids(ctx.gid); const sel = own.length > 1 ? own.filter((k) => v.kidsOwn.includes(k.id)) : own; return sel.map((k) => ({ key: childKeyOf(k), label: childTag(k) })); };
  if (ctx.teacher || v.dest === 'classe' || v.dest === 'kids') {
    // Liste des envois : [identifiant du groupe, public]
    const jobs = [];
    if (ctx.teacher) {
      v.groupsAll.forEach((gid) => jobs.push([gid, { type: 'classe' }]));
      const by = {}; v.pick.forEach((p) => { const [gid, key] = p.split('|'); (by[gid] = by[gid] || []).push(key); });
      Object.entries(by).forEach(([gid, keys]) => {
        const names = (IMP.roster.find((r) => r.gid === gid)?.kids || []).filter((k) => keys.includes(k.key)).map((k) => k.name);
        jobs.push([gid, { type: 'kids', keys, labels: names }]);
      });
    } else if (v.dest === 'classe') jobs.push([ctx.gid, { type: 'classe' }]);
    else { const all = ownSel(); jobs.push([ctx.gid, { type: 'kids', keys: all.map((k) => k.key), labels: all.map((k) => k.label) }]); }
    try {
      for (const [gid, aud] of jobs) {
        await B.addContent(gid, item, pages, aud);
        if (aud.type === 'classe') B.postFeed(gid, { title: item.title, label: ctx.label }).catch(() => {});
        dropContents(gid);
      }
      toast(jobs.every(([, a]) => a.type === 'kids') ? 'Partagé avec les familles choisies ✅' : 'Partagé avec la classe ✅');
    } catch (e) { toast('Enregistrement impossible : ' + frError(e)); S.modal = { type: 'import', stage: 'review' }; render(); return; }
  } else {
    await putDoc({ id: `${S.user.uid}:t:${Date.now().toString(36)}`, owner: S.user.uid, type: 'texte', priv: true, pages, size: 0, order: 0, createdAt: Date.now(), ...item });
    S.docs = null; toast('Enregistré sur cet appareil ✅');
  }
  IMP = null; render();
}
const canAdmin = () => S.isAdmin || (S.testMode && LB.getAcct() === 'papa');
const canDelete = (x) => !!(x.priv || x.mine || canAdmin() || S.profile?.role === 'enseignant');
function findContent(id) {
  for (const l of Object.values(S.contents)) if (Array.isArray(l)) { const x = l.find((k) => k.id === id); if (x) return x; }
  return (Array.isArray(S.docs) ? S.docs : []).find((d) => d.id === id && d.type === 'texte');
}

/* ---------- lecteur d'exercices : on peut quitter et reprendre plus tard ---------- */
// Opération à poser pour une question (si la question en est une)
const opOf = (it) => (it.type === 'pose' ? { op: it.op, x: it.x, y: it.y, r: it.r } : it.type === 'num' ? parseOp(it.q) : null);
const gridOf = (it) => { const o = opOf(it); return o && (it.type === 'pose' || (!S.direct && poseUseful(o))) ? buildModel(o) : null; };
const fmtAns = (it, v) => (it.type === 'pose' && String(v).includes(';') ? `${v.split(';')[0]}, reste ${v.split(';')[1] || '?'}` : v);
// « 📖 Français · Leçon : titre » : de quelle matière et de quelle leçon il s'agit
function ctxOf(d, src) {
  if (d.sub) { const m = SUBJECTS.find((x) => x.id === d.sub); return `${m?.emoji || ''} ${m?.nom || ''} · toutes les leçons`; }
  const x = findContent(d.id); const m = SUBJECTS.find((y) => y.id === x?.matiere);
  return `${m ? m.emoji + ' ' + m.nom + ' · ' : ''}${isHw(x || {}) ? 'Préparation du devoir' : 'Leçon'} : ${src.title}`;
}
function playView() {
  const P = S.play; const c = S.children.find((k) => k.id === P.childId); const it = P.items[P.i];
  const total = P.items.length; const finished = P.i >= total; const ev = P.mode === 'eval';
  const head = `<header class="top"><button class="back" data-a="playQuit">← Quitter (je reprendrai plus tard)</button><h1>${P.meta.ic} ${esc(P.meta.nom)}</h1>
    ${P.meta.ctx ? `<p class="sub ctx">${esc(P.meta.ctx)}</p>` : ''}<p class="sub">${esc(c.prenom)} · ${finished ? 'Terminé' : `question ${P.i + 1} sur ${total}`}</p></header>`;
  const bar = `<div class="bar"><i style="width:${Math.round((Math.min(P.i + (P.fb ? 1 : 0), total) / total) * 100)}%"></i></div>`;
  if (finished) {
    const ok = P.answers.filter((a) => a.ok).length; const note = Math.round((ok / total) * 40) / 2;
    if (P.review) {
      const rows = P.items.map((q, k) => { const a = P.answers[k]; if (!a) return ''; const g = a.vals && gridOf(q); const sh = !!(P.shown || {})[k] || a.ok;
        return `<div class="corr${a.ok ? ' good' : ''}"><b>${k + 1}.</b> ${esc(q.q.replace(/\n/g, ' '))}<br>${a.ok ? '✅' : '❌'} Ta réponse : <b class="${a.ok ? '' : 'red'}">${esc(fmtAns(q, a.v) || '—')}</b>${g ? renderModel(g, a.vals, 'check', { reveal: !!(P.shown || {})[k] }) : ''}
          ${!a.ok && !sh ? `<br><button class="btn small ghost" data-a="revShow" data-k="${k}">👁️ Voir la réponse</button>` : ''}${!a.ok && sh ? `<br>Réponse : <b>${esc(showAnswer(q))}</b>${q.expl ? `<br><span class="muted">${esc(q.expl)}</span>` : ''}` : ''}</div>`; }).join('');
      return `${head}<main class="main"><button class="btn ghost" data-a="revBack">← Retour au résultat</button><div class="section-title">Mon travail</div>${rows}<button class="btn ghost" data-a="playQuit">Quitter</button></main>`;
    }
    return `${head}<main class="main">${bar}<div class="card empty"><div class="big">${ok / total >= 0.8 ? '🏆' : ok / total >= 0.5 ? '👏' : '💪'}</div>
      <h3>${ev ? `Note : ${note} / 20` : `${ok} / ${total}`}</h3><p class="muted">${ok} bonne${ok > 1 ? 's' : ''} réponse${ok > 1 ? 's' : ''} sur ${total}${ev ? ' · enregistré avec la date et le parent' : ''}.</p>
      ${ok === total ? '<p class="muted">Aucune faute, bravo !</p>' : ''}</div>
      <button class="btn" data-a="revWork">📖 Revoir mon travail</button>
      <button class="btn" data-a="playAgain">${ev ? 'Refaire une évaluation' : 'Rejouer avec de nouvelles questions'}</button><button class="btn ghost" data-a="playQuit">Retour</button></main>`;
  }
  const grid = gridOf(it);
  const fb = !ev && P.fb ? `${grid && P.fb.vals ? renderModel(grid, P.fb.vals, 'check', { reveal: !!P.fb.show }) : ''}<p class="fb ${P.fb.ok ? 'ok' : 'ko'}">${P.fb.ok ? '✅ Bravo !' : '❌ Pas tout à fait.'}${!P.fb.ok && P.fb.show ? ` La bonne réponse : <b>${esc(showAnswer(it))}</b>` : ''}</p>${!P.fb.ok && P.fb.show && it.expl ? `<p class="muted">${esc(it.expl)}</p>` : ''}
    ${!P.fb.ok && !P.fb.show ? '<button class="btn ghost" data-a="showAns">👁️ Voir la réponse</button>' : ''}<button class="btn" data-a="playNext" autofocus>${P.i + 1 >= total ? 'Voir mon résultat' : 'Question suivante'}</button>` : '';
  const poseToggle = opOf(it) && it.type !== 'pose' && poseUseful(opOf(it)) && !(P.fb && !ev) ? `<button type="button" class="btn small ghost" data-a="playDirect">${S.direct ? '🧮 Poser le calcul' : '⌨️ Écrire seulement le résultat'}</button>` : '';
  const input = P.fb && !ev ? '' : grid
    ? `<form data-form="playAnswer">${renderModel(grid, P.vals || {}, 'edit', { live: !ev, pad: true })}<button class="btn" type="submit">Valider</button></form>${poseToggle}`
    : it.type === 'cmp'
    ? `<div class="cmpbtns">${['<', '=', '>'].map((v) => `<button class="btn" data-a="playCmp" data-v="${v}">${v}</button>`).join('')}</div>`
    : it.type === 'qcm' ? `<div class="opts">${it.opts.map((o, k) => `<button class="btn ghost" data-a="playOpt" data-k="${k}">${esc(o)}</button>`).join('')}</div>`
    : `<form data-form="playAnswer"><input id="pa" ${it.type === 'text' ? 'autocapitalize="none" spellcheck="false"' : 'inputmode="numeric"'} autocomplete="off" autofocus placeholder="Ta réponse"><button class="btn" type="submit">Valider</button></form>${poseToggle}`;
  const padOn = grid && !(P.fb && !ev);
  return `${head}<main class="main${padOn ? ' has-pad' : ''}">${bar}<div class="card qcard">${it.sec ? `<p class="secttl">Partie ${it.part || ''} · ${esc(it.sec)}</p>` : ''}<p class="q" style="white-space:pre-line">${esc(it.q)}</p>${input}${fb}</div></main>${padOn ? PAD : ''}`;
}
const PAD = `<div class="pad" aria-label="Chiffres">${[1, 2, 3, 4, 5].map((d) => `<button type="button" data-pad="${d}">${d}</button>`).join('')}<button type="button" class="del" data-pad="del">Effacer</button>${[6, 7, 8, 9, 0].map((d) => `<button type="button" data-pad="${d}">${d}</button>`).join('')}<button type="button" class="del" data-pad="next">Suivant</button></div>`;
// Bulle d'aide et couleurs des cases (entraînement seulement : jamais en évaluation)
function updateGuide() { /* les cases ne se colorent qu'après Valider */ }
async function playSave(done) {
  const P = S.play; const c = S.children.find((k) => k.id === P.childId); if (!c) return;
  const ok = P.answers.filter((a) => a.ok).length; const prev = progOf(c, P.key);
  const entry = { niveau: c.niveau, seed: P.seed, answers: P.answers, done: !!done, best: done ? Math.max(prev?.best ?? 0, ok) : prev?.best ?? null, at: Date.now() };
  let upd = { ...c, progress: { ...(c.progress || {}), [P.key]: entry } };
  if (done && P.mode === 'eval' && !P.saved) {
    P.saved = true;
    const ev = { at: Date.now(), titre: P.meta.nom.replace(/^Évaluation : /, ''), note: Math.round((ok / P.items.length) * 40) / 2, by: roleLabel(S.profile), ms: Date.now() - (P.t0 || Date.now()) };
    const ck = doneKey(c);
    if (ck) {
      try { await B.addEval(classGid(c), childKeyOf(c), ev); const d = S.done[ck] && S.done[ck] !== 'loading' ? S.done[ck] : { items: {}, evals: [] }; d.evals.push(ev); S.done[ck] = d; } catch { upd.evals = [...(c.evals || []), ev]; }
    } else upd.evals = [...(c.evals || []), ev];
  }
  try { await saveChild(upd); } catch { toast('Avancée non enregistrée (hors connexion ?)'); }
}

// Source de texte d'un exercice généré : un contenu précis, ou l'ensemble des leçons d'une matière pour le niveau de l'enfant
function subjectText(c, matiere) {
  const gid = classGid(c);
  return contentsFor(c, gid).filter((x) => x.matiere === matiere && x.kind !== 'devoir' && x.kind !== 'eval' && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau))).map((x) => x.text || '').join('\n');
}
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Leçons liées à un devoir : choisies à la main (x.liens) ou repérées dans le texte (« CALC5 », « dictée 11 », titre de la leçon…)
function linkedLessons(x, c) {
  const gid = classGid(c);
  const pool = contentsFor(c, gid).filter((k) => k.id !== x.id && !isHw(k) && (!(k.niveaux || []).length || k.niveaux.includes(c.niveau)));
  const manual = new Set(x.liens || []);
  const hay = norm(`${x.title} ${x.precision || ''} ${x.text || ''}`);
  const tokens = new Set();
  for (const m of hay.matchAll(/\b([a-z]{3,6})\s?(\d{1,2})\b/g)) tokens.add(m[1] + m[2]);
  for (const m of hay.matchAll(/\b(dictee|lecon|poesie|texte|chapitre|module|etape|seance)\s*(?:n°|no)?\s*(\d{1,2})\b/g)) tokens.add(m[1] + m[2]);
  const hit = (k) => {
    if (manual.has(k.id)) return true;
    const t = norm(`${k.title} ${k.precision || ''}`); const tn = t.replace(/\s+/g, '');
    if ([...tokens].some((tk) => tn.includes(tk))) return true;
    const words = [...new Set(t.match(/[a-z]{5,}/g) || [])];
    return words.length > 0 && words.filter((w) => hay.includes(w)).length >= Math.min(2, words.length) && words.length >= 2;
  };
  return pool.filter(hit);
}
const linkedIds = (x, c) => linkedLessons(x, c).map((k) => k.id);
const genData = (x, c) => `data-id="${esc(x.id)}"${linkedIds(x, c).length ? ` data-ids="${esc(linkedIds(x, c).join(','))}"` : ''}`;
const genTextOf = (x, c) => `${x.text || ''}\n${linkedLessons(x, c).map((k) => k.text || '').join('\n')}`;
function genSource(c, d) {
  if (d.sub) { const text = subjectText(c, d.sub); const m = SUBJECTS.find((x) => x.id === d.sub); return { key: 'sub-' + d.sub, title: `Mes leçons de ${m ? m.nom.toLowerCase() : d.sub}`, text }; }
  const x = findContent(d.id); if (!x) return null;
  const ids = d.ids ? d.ids.split(',').filter(Boolean) : [];
  const extra = ids.map((i) => findContent(i)).filter(Boolean).map((k) => k.text || '').join('\n');
  return { key: ids.length ? `${x.id}+${ids.length}` : x.id, title: x.title, text: `${x.text || ''}\n${extra}` };
}
const MATPRE = [[/^(CALC|PROB|GEOM|MESU|NUM|FRAC)/i, 'maths'], [/^(VOC|DICT|GRAM|CONJ|ORTH|LECT|POES)/i, 'francais']];
const MATWORD = [[/fran[cç]ais/i, 'francais'], [/math/i, 'maths'], [/histoire/i, 'histoire'], [/g[ée]o/i, 'geographie'], [/anglais/i, 'anglais'], [/science/i, 'sciences'], [/\bemc\b/i, 'emc']];
function subjOf(seg, tok, x) {
  for (const [re, m] of MATPRE) if (re.test(tok)) return m;
  for (const [re, m] of MATWORD) if (re.test(seg)) return m;
  return x.matiere || 'francais';
}
// Les codes du cahier de textes (O1, VOC3, CALC5, dictée 11…) deviennent des liens vers la leçon concernée
function linkify(html, x) {
  const re = /\b((?:[Dd]ict[ée]e|[Ll]e[cç]on|[Pp]o[ée]sie)\s+(?:n°\s*)?\d{1,2})\b|\b([A-Z]{1,5}\d{1,2})\b/g;
  return html.split(/(<[^>]+>)/).map((seg, i) => (i % 2 ? seg : seg.replace(re, (m, w, code) => {
    if (code && /^(CM|CE|CP)\d?$/.test(code)) return m;
    const tok = w || code; return `<a class="lk" data-a="lessonLink" data-t="${tok}" data-m="${subjOf(seg, tok, x)}">${m}</a>`;
  }))).join('');
}
function prepBlock(x, c) {
  const lk = linkedLessons(x, c); const sub = SUBJECTS.find((m) => m.id === x.matiere);
  const txt = genTextOf(x, c); const n = genCountText(txt);
  return `<div class="prep"><h3>📚 Pour te préparer</h3>
    ${lk.map((k) => `<button class="btn ghost lessonbtn" data-a="contentOpen" data-id="${esc(k.id)}" data-from="1">${kindOf(k.kind)[1]} Revoir : ${esc(k.title)}</button>`).join('')}
    ${!lk.length && sub ? `<p class="hint">Aucune leçon n'est reliée à ce devoir pour l'instant.</p><button class="btn ghost lessonbtn" data-a="hwSubject" data-id="${esc(x.matiere)}">📚 Voir les leçons de ${esc(sub.nom.toLowerCase())}</button>` : ''}
    ${genButtons(genData(x, c), n)}${n < 3 ? '<p class="hint">Pas assez de matière dans ce devoir pour créer des questions ; ouvrez une leçon pour vous entraîner.</p>' : ''}</div>`;
}
const genButtons = (data, count) => (count >= 3 && !ro() ? `<div class="act" style="margin:12px 0 0"><button class="btn small" data-a="genStart" ${data} data-mode="train">✏️ S'entraîner</button><button class="btn small soft" data-a="genStart" ${data} data-mode="eval">🎯 Évaluation</button></div>` : '');

/* ---------- devoirs et évaluations ---------- */
const isHw = (x) => x.kind === 'devoir' || x.kind === 'eval';
const fmtDate = (iso) => { const d = new Date(iso + 'T12:00:00'); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// À faire d'abord par date (sans date à la fin), puis du plus récent au plus ancien
const hwSort = (a, b) => (a.pour || '9999').localeCompare(b.pour || '9999') || (b.createdAt || 0) - (a.createdAt || 0);
const fmtShort = (iso) => { const d = new Date(iso + 'T12:00:00'); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }); };
const fmtStamp = (ts) => { const d = new Date(ts); return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; };
// Devoirs faits : partagés entre les deux parents de l'enfant quand il est dans une classe, sinon gardés sur l'appareil
const doneKey = (c) => { const gid = classGid(c); return gid ? cKey(gid, childKeyOf(c)) : null; };
function loadDone(c) {
  const ck = doneKey(c); if (!ck || S.done[ck] !== undefined) return;
  S.done[ck] = 'loading';
  B.listDone(classGid(c), childKeyOf(c)).then((d) => { S.done[ck] = d; render(); }).catch(() => { S.done[ck] = { items: {}, evals: [] }; });
}
function faitsOf(c) {
  const out = {};
  Object.entries(c.faits || {}).forEach(([k, v]) => { out[k] = typeof v === 'number' ? { at: v, by: '' } : v; });
  const ck = doneKey(c); if (ck) { loadDone(c); const d = S.done[ck]; if (d && d !== 'loading') Object.assign(out, d.items); }
  return out;
}
const evalsOf = (c) => { const ck = doneKey(c); const d = ck && S.done[ck]; return [...(d && d !== 'loading' ? d.evals : []), ...(c.evals || [])].sort((a, b) => b.at - a.at); };
function hwRow(x, c) {
  const [, ic, lb] = kindOf(x.kind); const sub = SUBJECTS.find((m) => m.id === x.matiere);
  const dn = c ? faitsOf(c)[x.id] : null; const late = x.pour && !dn && x.pour < todayISO();
  const pills = [`<span class="pill">${lb}</span>`, sub ? `<span class="pill">${esc(sub.nom)}</span>` : '', (x.niveaux || []).length ? `<span class="pill">${esc(x.niveaux.join(' · '))}</span>` : '',
    x.pour ? `<span class="pill ${late ? 'late' : 'gold'}">Pour ${esc(fmtShort(x.pour))}${late ? ' · en retard' : ''}</span>` : ''].join('');
  const lk = c ? linkedLessons(x, c) : [];
  const gen = c && !ro() && genCountText(genTextOf(x, c)) >= 3 ? `<button class="btn small soft" data-a="genStart" ${genData(x, c)} data-mode="train">✏️ S'entraîner</button>` : '';
  return `<div class="card hw" data-a="contentOpen" data-id="${esc(x.id)}"><div class="hwt"><span class="ic">${ic}</span><b>${esc(x.title)}</b></div>
    <div class="meta">${pills}${lk.length ? `<span class="pill ok">📘 ${lk.length} leçon${lk.length > 1 ? 's' : ''} liée${lk.length > 1 ? 's' : ''}</span>` : ''}</div>${x.precision ? `<p class="prec">${esc(x.precision)}</p>` : ''}
    ${dn ? `<p class="stamp">✔ Fait le ${esc(fmtStamp(dn.at))}${dn.by ? ' · ' + esc(dn.by) : ''}</p>` : ''}
    ${c && !ro() ? `<div class="act"><button class="btn small ${dn ? 'ghost' : ''}" data-a="hwDone" data-id="${esc(x.id)}">${dn ? '↩ À refaire' : '✔ Fait'}</button>${gen}</div>` : ''}</div>`;
}
function hwButtons(attrs) {
  return ro() ? '' : `<button class="btn" data-a="hwWrite" ${attrs}>✍️ Écrire un devoir</button>
    ${importButton(attrs + ' data-kind="devoir"', 'Ou ajouter un devoir depuis un document')}`;
}
const MOISN = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function calendarView(all, c) {
  const F = faitsOf(c); const today = todayISO();
  const mk = S.calMonth || (S.calDay || today).slice(0, 7); const [Y, M] = mk.split('-').map(Number);
  const first = new Date(Y, M - 1, 1); const lead = (first.getDay() + 6) % 7; const days = new Date(Y, M, 0).getDate();
  const by = {}; all.filter((x) => x.pour).forEach((x) => { (by[x.pour] = by[x.pour] || []).push(x); });
  const sel = S.calDay && S.calDay.startsWith(mk) ? S.calDay : (today.startsWith(mk) ? today : `${mk}-01`);
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="cd off"></span>');
  for (let d = 1; d <= days; d++) {
    const iso = `${mk}-${String(d).padStart(2, '0')}`; const list = by[iso] || [];
    const dots = list.slice(0, 4).map((x) => `<i class="dot ${F[x.id] ? 'ok' : iso < today ? 'late' : 'todo'}${x.kind === 'eval' ? ' ev' : ''}"></i>`).join('');
    cells.push(`<button class="cd${iso === today ? ' today' : ''}${iso === sel ? ' sel' : ''}" data-a="calDay" data-d="${iso}"><b>${d}</b><span class="dots">${dots}</span></button>`);
  }
  const day = (by[sel] || []).sort(hwSort); const noDate = all.filter((x) => !x.pour && !F[x.id]);
  return `<div class="card cal"><div class="calhead"><button class="btn small ghost" data-a="calNav" data-d="-1" aria-label="Mois précédent">‹</button><b>${MOISN[M - 1]} ${Y}</b><button class="btn small ghost" data-a="calNav" data-d="1" aria-label="Mois suivant">›</button></div>
    <div class="calgrid">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span class="cw">${x}</span>`).join('')}${cells.join('')}</div>
    <p class="legend"><i class="dot todo"></i> à faire <i class="dot late"></i> en retard <i class="dot ok"></i> fait <i class="dot todo ev"></i> évaluation</p></div>
    <div class="section-title">${esc(fmtDate(sel))}</div>
    ${day.map((x) => hwRow(x, c)).join('') || '<div class="card"><p class="muted">Rien de prévu ce jour-là.</p></div>'}
    ${noDate.length ? `<div class="section-title">Sans date</div>${noDate.map((x) => hwRow(x, c)).join('')}` : ''}`;
}
function devoirsView() {
  const c = active(); const gid = classGid(c);
  if (!gid && !(Array.isArray(S.docs) && S.docs.some((d) => d.type === 'texte' && isHw(d)))) {
    if (S.docs === null) loadDocs();
    return `<div class="card empty"><div class="big">📝</div><h3>Les devoirs de ${esc(c.prenom)}</h3>
      <p class="muted">Choisissez la classe de l'enfant (onglet Classe) pour retrouver ici les devoirs et évaluations partagés.</p></div>`;
  }
  const every = contentsFor(c, gid).filter((x) => isHw(x) && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau)));
  const present = SUBJECTS.filter((m) => every.some((x) => x.matiere === m.id));
  if (S.hwSub && !present.some((m) => m.id === S.hwSub)) S.hwSub = null;
  const all = S.hwSub ? every.filter((x) => x.matiere === S.hwSub) : every;
  const chipsSub = present.length > 1 ? `<div class="chips" style="margin:0 0 10px"><button class="chip ${S.hwSub ? '' : 'on'}" data-a="hwSubFilter" data-id="">Toutes</button>${present.map((m) => `<button class="chip ${S.hwSub === m.id ? 'on' : ''}" data-a="hwSubFilter" data-id="${m.id}">${m.emoji} ${esc(m.nom)}</button>`).join('')}</div>` : '';
  const F = faitsOf(c);
  const todo = all.filter((x) => !F[x.id]).sort(hwSort);
  const done = all.filter((x) => F[x.id]).sort((a, b) => F[b.id].at - F[a.id].at);
  const evs = evalsOf(c);
  const attrs = gid ? `data-gid="${esc(gid)}" data-n="${esc(c.niveau)}" data-mat="francais" data-label="${esc(labelFor(c))}"` : '';
  const cal = S.hwView === 'cal';
  const toggle = `<div class="seg"><button class="${cal ? '' : 'on'}" data-a="hwView" data-v="list">📋 Liste</button><button class="${cal ? 'on' : ''}" data-a="hwView" data-v="cal">📅 Calendrier</button></div>`;
  if (cal) return `${toggle}${chipsSub}${calendarView(all, c)}${evs.length ? `<div class="section-title">Évaluations faites</div><div class="card">${evs.slice(0, 15).map((v) => `<div class="evrow"><span><b>${esc(v.titre)}</b><br><span class="muted">${esc(fmtStamp(v.at))}${v.by ? ' · ' + esc(v.by) : ''}</span></span><b>${esc(String(v.note))}/20</b></div>`).join('')}</div>` : ''}${gid ? hwButtons(attrs) : ''}`;
  return `${toggle}${chipsSub}<div class="section-title">À faire (${todo.length})</div>
    ${todo.map((x) => hwRow(x, c)).join('') || '<div class="card"><p class="muted">Rien à faire pour le moment 🎉</p></div>'}
    ${done.length ? `<details class="card"><summary><b>Déjà faits (${done.length})</b></summary>${done.map((x) => hwRow(x, c)).join('')}</details>` : ''}
    ${evs.length ? `<div class="section-title">Évaluations faites</div><div class="card">${evs.slice(0, 15).map((v) => `<div class="evrow"><span><b>${esc(v.titre)}</b><br><span class="muted">${esc(fmtStamp(v.at))}${v.by ? ' · ' + esc(v.by) : ''}</span></span><b>${esc(String(v.note))}/20</b></div>`).join('')}</div>` : ''}
    ${gid ? hwButtons(attrs) : ''}`;
}

/* ---------- classe ---------- */
function groupLabel(g) { return `${g.niveau} · ${g.enseignant}`; }
const teacherName = (t) => `${t.genre} ${t.nom}`;

// Annuaire partagé des enseignants (chargé à la demande)
async function loadTeachers() {
  if (S.teachers === 'loading') return;
  S.teachers = 'loading';
  try { S.teachers = await B.listTeachers(); } catch { S.teachers = []; }
  if (S.tab === 'classe' || isStaff()) render();
}

function createClassForm(c) {
  if (S.teachers === null) loadTeachers();
  const loaded = Array.isArray(S.teachers);
  const list = loaded ? S.teachers.filter((t) => (t.niveaux || []).includes(c.niveau)) : [];
  return `<form class="card" data-form="createClass"><h3>La classe de ${esc(c.prenom)}</h3>
      <label for="g-ens">Choix de l'enseignant(e)</label>
      <select id="g-ens" ${loaded ? '' : 'disabled'}>${loaded ? `<option value="" selected>–</option>${list.map((t) =>
        `<option value="${esc(t.id)}">${esc(teacherName(t))} · ${esc(t.prenom)} (${esc((t.niveaux || []).join(', '))})</option>`).join('')}
        <option value="__new">Mon enseignant(e) n'est pas dans la liste</option>` : '<option>Chargement…</option>'}</select>
      <div id="g-new" hidden>
        <label for="t-genre">Genre</label>
        <select id="t-genre"><option value="">–</option><option>Monsieur</option><option>Madame</option></select>
        <label for="t-nom">Nom de famille</label>
        <input id="t-nom" maxlength="40" autocomplete="off">
        <label for="t-prenom">Prénom</label>
        <input id="t-prenom" maxlength="40" autocomplete="off">
        <label>Niveaux présents dans la classe</label>
        <div class="lvls">${NIVEAUX.map((n) => `<label><input type="checkbox" value="${n}" ${n === c.niveau ? 'checked disabled' : ''}><span>${n}</span></label>`).join('')}</div>
        <p class="hint">Cochez tous les niveaux de la classe. Une seule fois : l'enseignant(e) sera ensuite proposé(e) à tous les parents.</p>
      </div>
      <p class="hint">${esc(c.niveau)} · année ${esc(S.year)}</p>
      <p class="err" id="g-err" hidden></p>
      <button class="btn" type="submit">Valider</button></form>`;
}

function verifyBanner() {
  const t = lastSent();
  return `<div class="banner"><b>✉️ Une dernière étape : confirmez votre adresse mail</b>
    <p>Pour choisir la classe de votre enfant, votre adresse <b>${esc(S.user.email)}</b> doit être confirmée. Cela protège les classes contre les faux comptes.</p>
    <p>${t ? `Dernier mail envoyé le ${esc(fmt(t))}. ` : 'Aucun mail envoyé pour l\'instant. '}<b>Regardez aussi dans vos spams (courriers indésirables).</b> Cliquez sur le lien du mail, puis revenez ici.</p>
    ${S.vErr ? `<p class="err">L'envoi a échoué : ${esc(S.vErr)}</p>` : ''}
    <div class="btns"><button class="btn small" data-a="verifyCheck">J'ai vérifié</button>
    <button class="btn small ghost" data-a="verifyResend" ${S.vBusy ? 'disabled' : ''}>${S.vBusy ? 'Envoi…' : t ? 'Renvoyer le mail' : 'Envoyer le mail'}</button></div>
    <details class="more"><summary>Je ne reçois aucun mail</summary>
      <p>Certaines messageries, surtout Hotmail et Outlook, bloquent parfois ce type de mail sans même le mettre dans les spams. Vous pouvez :</p>
      <p>• chercher dans « Courrier indésirable », « Autres » et « Corbeille », et ajouter <b>noreply@aide-scolaire-25e73.firebaseapp.com</b> à vos expéditeurs approuvés ;</p>
      <p>• ou vous déconnecter et toucher <b>Continuer avec Google</b> : avec un compte Google, aucune confirmation par mail n'est nécessaire.</p>
    </details></div>`;
}

function classeView(c) {
  if (needsVerify()) return verifyBanner();
  if (needsNom(c)) return `<div class="card soft"><b>Un détail avant de continuer</b><p class="muted">Complétez les 3 premières lettres du nom de famille de ${esc(c.prenom)}. Elles servent à ne pas confondre deux enfants de même prénom.</p>
    <button class="btn" data-a="editChild" data-id="${esc(c.id)}">Compléter</button></div>`;
  if (c.classe?.pending) return pendingView(c);
  if (c.classe) return memberView(c);
  if (S.join && S.join.childId === c.id) return joinAskView(c);
  return `<div class="card soft"><b>Classe</b><p class="muted">Choisissez l'enseignant(e) de ${esc(c.prenom)} : vous retrouverez ici les leçons et devoirs de sa classe.</p></div>
    ${createClassForm(c)}
    ${S.error && S.errorFor === 'join' ? `<p class="err">${esc(S.error)}</p>` : ''}`;
}

// Un enfant porte déjà le même prénom + initiale : on demande s'il s'agit du même
function joinAskView(c) {
  const j = S.join;
  const tag = childTag({ prenom: c.prenom, initiale: j.init });
  if (j.step === 'letters') {
    return `<form class="card" data-form="joinLetters"><h3>Distinguer les deux enfants</h3>
      <p class="muted">Pour être sûr de ne pas les confondre, écrivez les ${j.n} premières lettres du nom de famille de ${esc(c.prenom)} (ou le nom entier s'il est plus court).</p>
      <label for="g-let">Début du nom de famille</label>
      <input id="g-let" required maxlength="12" autocomplete="off" style="text-transform:capitalize;max-width:160px">
      ${S.error && S.errorFor === 'letters' ? `<p class="err">${esc(S.error)}</p>` : ''}
      <button class="btn" type="submit">Continuer</button>
      <button class="btn ghost" type="button" data-a="joinCancel">Annuler</button></form>`;
  }
  return `<div class="card"><h3>Un enfant porte déjà ce nom</h3>
    <p>Un enfant est déjà inscrit dans cette classe sous « ${esc(tag)} ».</p>
    <p><b>S'agit-il de ${esc(c.prenom)}, ou d'un autre enfant ?</b></p>
    <button class="btn" data-a="joinSame">Oui, c'est le même enfant</button>
    <p class="hint">Le premier parent inscrit pour cet enfant devra accepter votre demande.</p>
    <button class="btn soft" data-a="joinOther">Non, c'est un autre enfant</button>
    <p class="hint">Vous écrirez davantage de lettres de son nom de famille pour les distinguer, et vous entrerez directement.</p>
    <button class="btn ghost" data-a="joinCancel">Annuler</button></div>`;
}

// Entrée directe si l'enfant est nouveau dans le groupe ; sinon on pose la question
async function startJoin(c, g, init) {
  const key = kidKey(c.prenom, init);
  if (!(await B.kidExists(g.groupId, key))) {
    try {
      const r = await B.joinNew(g.groupId, g.code, labelFor({ ...c, initiale: init }), key);
      await saveChild({ ...c, initiale: init, classe: r });
      S.join = null; setError(''); render(); toast('Classe enregistrée ✅'); return;
    } catch (err) {
      // quelqu'un vient d'inscrire cet enfant à l'instant : on pose la question
      if (err?.code !== 'permission-denied' || !(await B.kidExists(g.groupId, key))) throw err;
    }
  }
  S.join = { childId: c.id, g, init, step: 'ask', n: 3 };
  setError(''); render();
}

function pendingView(c) {
  return `<div class="card empty"><div class="big">⏳</div><h3>Demande envoyée</h3>
    <p class="muted">Vous avez indiqué que ${esc(c.prenom)} est déjà inscrit dans cette classe : le premier parent inscrit pour cet enfant doit accepter votre demande. Il verra la mention « ${esc(labelFor(c))} » et votre adresse mail partiellement masquée.</p>
    <button class="btn" data-a="checkJoin">Vérifier maintenant</button>
    <button class="btn ghost" data-a="cancelJoin">Annuler la demande</button></div>`;
}

function memberView(c) {
  const g = c.classe;
  const info = S.groups[g.groupId];
  if (!info) loadGroup(g.groupId);
  const pending = info?.pending || [];
  if (!S.codePub) S.codePub = {};
  if (!S.codePub[g.groupId] && g.code) { S.codePub[g.groupId] = 1; B.publishClassCode?.({ niveau: g.niveau, annee: g.annee, teacherId: info?.teacherId || g.teacherId, code: g.code }); }
  if (S.teachers === null) loadTeachers();
  const tch = Array.isArray(S.teachers) ? S.teachers.find((t) => t.id === (g.teacherId || info?.teacherId)) : null;
  const ens = tch ? `${teacherName(tch)}${tch.prenom ? ' · ' + tch.prenom : ''}` : (g.enseignant && !/undefined/.test(g.enseignant) ? g.enseignant : 'non renseigné');
  const items = contentsFor(c, g.groupId).filter((x) => !x.priv && (!(x.niveaux || []).length || x.niveaux.includes(c.niveau))).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const F = faitsOf(c); const hw = items.filter((x) => isHw(x) && !F[x.id]);
  const bySub = SUBJECTS.map((m) => [m, items.filter((x) => x.matiere === m.id && !isHw(x))]).filter(([, l]) => l.length);
  const hist = items.slice(0, 20).map((x) => `<div class="evrow" data-a="contentOpen" data-id="${esc(x.id)}" style="cursor:pointer"><span><b>${kindOf(x.kind)[1]} ${esc(x.title)}</b><br><span class="muted">${x.fromTeacher ? 'Enseignant(e)' : 'Un parent'} · ${esc(fmtStamp(x.createdAt || Date.now()))}</span></span></div>`).join('');
  return `<div class="card"><h3>${esc(c.niveau)} · ${esc(c.prenom)}</h3>
      <p><b>👩‍🏫 Enseignant(e) :</b> ${esc(ens)}</p>
      <p class="muted">Classe de ${esc(c.niveau)} · année ${esc(g.annee)}</p>
      ${shareButton()}
      <button class="btn danger" data-a="leaveClass">Quitter cette classe</button></div>
    ${pending.length ? `<div class="card"><h3>Demandes pour ${esc(c.prenom)}</h3>
      ${pending.map((p) => `<div class="req"><b>${esc(p.label)}</b>
        <span class="muted">${esc(p.emailMasked || '')} · ${fmt(p.createdAt)}</span>
        <p class="hint" style="margin:4px 0">Ce parent dit être un parent de ${esc(c.prenom)}. Acceptez seulement si vous le connaissez.</p>
        <div class="btns"><button class="btn small" data-a="approve" data-g="${esc(g.groupId)}" data-u="${esc(p.uid)}">Accepter</button>
        <button class="btn small ghost" data-a="reject" data-g="${esc(g.groupId)}" data-u="${esc(p.uid)}">Refuser</button></div></div>`).join('')}</div>` : ''}
    <div class="section-title">Dans la classe</div>
    <div class="card">
      <div class="evrow" data-a="tab" data-id="devoirs" style="cursor:pointer"><span><b>📝 Devoirs à faire</b></span><b>${hw.length}</b></div>
      ${bySub.map(([m, l]) => `<div class="evrow" data-a="hwSubject" data-id="${esc(m.id)}" style="cursor:pointer"><span><b>${m.emoji} ${esc(m.nom)}</b></span><b>${l.length}</b></div>`).join('') || '<p class="muted">Aucune leçon pour l\'instant.</p>'}
    </div>
    <div class="section-title">Historique de la classe</div>
    <div class="card">${hist || '<p class="muted">Les leçons, exercices et devoirs ajoutés apparaîtront ici, avec la date et la mention de qui les a ajoutés.</p>'}</div>`;
}

async function loadGroup(gid) {
  if (S.groups[gid]?.loading) return;
  S.groups[gid] = { ...(S.groups[gid] || { pending: [] }), loading: true };
  try {
    S.groups[gid] = { pending: await B.listPending(gid) };
  } catch { S.groups[gid] = { pending: [], error: true }; }
  if (S.tab === 'classe') render();
}

async function checkPending(c, silent) {
  const g = await B.checkJoin(c.classe.groupId);
  if (!g) { if (!silent) toast('Toujours en attente d\'un parent de la classe.'); return; }
  if (g.niveau !== c.niveau) {
    await B.leaveGroup(g.groupId); await saveChild({ ...c, classe: null }); render();
    toast(`Cette classe est en ${g.niveau}, alors que ${c.prenom} est en ${c.niveau}.`); return;
  }
  await saveChild({ ...c, classe: g }); render(); toast('Demande acceptée ✅');
  try { await B.addNotif({ ic: '✅', text: `Votre demande pour ${c.prenom} a été acceptée : vous êtes dans la classe ${groupLabel(g)}.`, go: 'classe' }); S.events = await B.listNotifs(); paintBadges(); } catch { /* sans gravité */ }
}

/* ---------- profil ---------- */
function profilView() {
  return `<div class="section-title" style="margin-top:4px">Moi</div>
    <div class="card row"><div class="grow"><b>${S.profile?.prenom ? esc(S.profile.prenom) + ' · ' : ''}${esc(roleLabel(S.profile))}</b><p class="muted">${S.profile?.prenom ? 'Votre prénom reste privé.' : 'Ajoutez votre prénom : il remplacera l\'adresse mail en haut.'}</p></div>
      <button class="btn small soft" data-a="editRole">Modifier</button></div>
    <div class="section-title">Mes enfants</div>
    ${S.children.map((c) => `<div class="card row"><div class="avatar">${esc(c.avatar || '🙂')}</div>
      <div class="grow"><b>${esc(childTag(c))}</b><p class="muted">${esc(c.niveau)} · ${esc(c.anneeScolaire)}</p>
      <p class="hint" style="margin-top:2px">${(c.historique || []).map((h) => `${esc(h.annee)} : ${esc(h.niveau)}`).join(' → ')}</p></div>
      <button class="btn small soft" data-a="editChild" data-id="${c.id}">Modifier</button></div>`).join('')}
    <button class="btn" data-a="addChild">＋ Ajouter un enfant</button>
    ${yearCard()}
    ${testSection()}
    <div class="section-title">Application</div>
    ${installButton()}${shareButton()}
    <div class="section-title">Compte</div>
    <div class="card">${needsVerify() ? '<p class="muted">⚠️ Adresse mail pas encore confirmée : c\'est nécessaire pour choisir la classe (voir l\'onglet Classe).</p>' : ''}<p class="muted">Connecté avec <b>${esc(S.user.email || 'mode test')}</b>${B.mode === 'local' ? ' (mode test sur cet appareil)' : ''}.<br>Plusieurs enfants peuvent partager la même adresse, chacun garde son historique, et tout se retrouve sur vos autres appareils.</p>
      <button class="btn ghost" data-a="logout">Se déconnecter</button></div>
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
  } else if (m.type === 'role') {
    inner = `<h2>Qui êtes-vous ?</h2>${roleForm(S.profile, true)}`;
  } else if (m.type === 'notifs') {
    const acts = alertList(); const news = newsList();
    inner = `<h2>🔔 Notifications</h2>
      ${acts.length ? `<div class="section-title">À faire</div>${acts.map((a) => `<div class="notif todo"><span class="ni">${a.ic}</span><div class="grow">${esc(a.text)}</div>
        <button class="btn small" data-a="notifGo" data-go="${a.go}" data-child="${esc(a.child || '')}">Voir</button></div>`).join('')}` : ''}
      ${news.length ? `<div class="section-title">Nouveautés</div>${news.map((n) => `<div class="notif ${n.at > (m.seenBefore || 0) ? 'new' : ''}"><span class="ni">${n.ic}</span>
        <div class="grow">${esc(n.text)}<span class="muted">${esc(fmt(n.at))}</span></div></div>`).join('')}` : ''}
      ${!acts.length && !news.length ? '<p class="muted" style="margin:14px 0">Rien de nouveau pour le moment.</p>' : ''}`;
  } else if (m.type === 'year') {
    inner = `<h2>Année scolaire</h2><p class="muted">Toute l'application suit l'année choisie : enfants, classes, leçons et devoirs.</p>${yearBar()}`;
  } else if (m.type === 'import') {
    inner = m.stage === 'read'
      ? `<h2>Lecture en cours…</h2><p class="muted" id="imp-step" style="margin:10px 0">Préparation…</p><p class="big-pct" id="imp-pct"></p><p class="hint">La première lecture d'un PDF ou d'une photo peut prendre un moment (connexion nécessaire).</p>`
      : importForm();
  } else if (m.type === 'content') {
    const x = m.item; const [, , lb] = kindOf(x.kind); const n = x.nPages || (x.pages || []).length;
    inner = `${m.canBack ? '<button class="back inmodal" data-a="contentBack">← Retour</button>' : ''}<h2>${esc(x.title)}</h2><p class="muted">${lb} · ${esc((x.niveaux || []).join(', '))}${x.domaine ? ' · ' + esc(x.domaine) : ''}</p>
      ${x.pour ? `<p class="note">Pour le ${esc(fmtDate(x.pour))}</p>` : ''}${x.precision ? `<p class="note">${esc(x.precision)}</p>` : ''}${n ? (m.pages ? m.pages.map((img) => `<img class="pg" src="${img}" alt="">`).join('') : `<button class="btn ghost" data-a="contentPages">📄 Voir la fiche d'origine (${n} page${n > 1 ? 's' : ''})</button>`) : ''}<div class="ctext">${isHw(x) ? linkify(textToHtml(x.text, esc), x) : textToHtml(x.text, esc)}</div>
      ${isHw(x) && active() ? prepBlock(x, active()) : active() ? genButtons(`data-id="${esc(x.id)}"`, genCount(x)) : ''}
      ${canDelete(x) ? '<button class="btn danger" data-a="contentDel">Supprimer</button>' : ''}`;
  } else if (m.type === 'confirm') {
    inner = `<h2>${esc(m.title)}</h2><p class="muted" style="margin:10px 0 16px">${esc(m.text)}</p>
      <button class="btn" data-a="confirmYes">${esc(m.ok)}</button><button class="btn ghost" data-a="closeModal">Annuler</button>`;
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
  return `<div class="overlay" data-a="overlay"><div class="sheet"><button class="xbtn" data-a="closeModal" aria-label="Fermer">✕</button>${inner}</div></div>`;
}

/* Fenêtre « Valider / Annuler » demandée avant tout enregistrement de fichier */
function askConfirm({ title, text, ok = 'Valider' }) {
  return new Promise((resolve) => { S.modal = { type: 'confirm', title, text, ok, resolve }; render(); });
}

async function playAnswer(raw, vals) {
  const P = S.play; if (!P || P.fb) return;
  const it = P.items[P.i]; const ok = checkAnswer(it, raw); P.vals = null;
  P.answers.push({ v: String(raw).trim(), ok, ...(vals ? { vals } : {}) });
  if (P.mode === 'eval') { P.i += 1; const fin = P.i >= P.items.length; render(); await playSave(fin); return; }
  P.fb = { ok, vals }; render(); await playSave(false);
}

/* ================================================================ actions */
function setError(msg, f) { S.error = msg; S.errorFor = f || ''; }

async function saveChild(c) {
  const prev = S.children.find((k) => k.id === c.id);
  const saved = await B.saveChild(c);
  const i = S.children.findIndex((k) => k.id === saved.id);
  if (i >= 0) S.children[i] = saved; else S.children.push(saved);
  S.children = sortKids(S.children);
  // Nom de famille complet : transmis à la fiche de membre du groupe (vu par l'enseignant et la direction)
  if (saved.nomComplet && saved.classe && !saved.classe.pending && (prev?.nomComplet !== saved.nomComplet || prev?.classe?.groupId !== saved.classe.groupId)) {
    B.setFullName?.(saved.classe.groupId, childKeyOf(saved), saved.nomComplet).catch(() => {});
  }
  return saved;
}

async function leaveGroupIfUnused(groupId, exceptId) {
  const still = S.children.some((k) => k.id !== exceptId && k.classe?.groupId === groupId);
  if (!still) { try { await B.leaveGroup(groupId); } catch { /* sans gravité */ } }
  delete S.groups[groupId];
}

const actions = {
  reload: () => location.reload(),
  async google() {
    setError(''); try { await B.loginGoogle(); } catch (e) { setError(frError(e)); render(); }
  },
  async local() { await LB.loginLocal(); },
  showmail() { S.mailOpen = true; setError(''); render(); },
  async forgot() {
    const email = document.getElementById('m-email')?.value.trim();
    if (!email) { setError('Saisissez d\'abord votre adresse mail.'); render(); return; }
    S.mailEmail = email; S.mailPw = document.getElementById('m-pw')?.value || '';
    try {
      await B.resetPassword(email);
      setError(''); S.notice = `Si un compte existe pour ${email}, un mail vient d'être envoyé. Vérifiez aussi votre dossier spam (courriers indésirables).`;
    } catch (e) { S.notice = ''; setError(frError(e)); }
    render();
  },
  async logout() { if (S.testMode) return actions.testOff(); await B.logout(); },
  async verifyCheck() {
    S.user = await B.refreshUser(); await checkDirection(); render();
    if (needsVerify()) toast('Adresse pas encore confirmée. Regardez dans vos spams, puis réessayez.');
    else toast('Adresse vérifiée ✅');
  },
  async verifyResend() { await sendVerify(); },
  yearPick(t) { S.year = t.dataset.y; localStorage.setItem('mc_year', S.year); S.modal = null; S.tab = 'home'; S.subject = null; S.tg = null; render(); },
  yearChange() { S.modal = { type: 'year' }; render(); },
  yearBack() { S.year = curYear; localStorage.setItem('mc_year', curYear); S.tab = 'home'; S.subject = null; render(); },
  hwWrite(t) { startWrite(importCtx(t.dataset)); },
  async hwDone(t) {
    const c = S.children.find((k) => k.id === active()?.id); if (!c) return;
    const cid = t.dataset.id; const was = !!faitsOf(c)[cid];
    const entry = was ? null : { at: Date.now(), by: roleLabel(S.profile) };
    const ck = doneKey(c);
    if (ck) {
      const d = S.done[ck] && S.done[ck] !== 'loading' ? S.done[ck] : { items: {}, evals: [] };
      if (entry) d.items[cid] = entry; else delete d.items[cid];
      S.done[ck] = d; render();
      try { await B.setDone(classGid(c), childKeyOf(c), cid, entry); } catch (e) { toast('Non enregistré : ' + frError(e)); delete S.done[ck]; render(); }
    } else {
      const faits = { ...(c.faits || {}) }; if (entry) faits[cid] = entry; else delete faits[cid];
      await saveChild({ ...c, faits }); render();
    }
  },
  async tgSwitch(t) {
    const g = teacherGroupList().find((x) => x.gid === t.dataset.id); if (!g || g.gid === (S.tg || teacherGroupList()[0]?.gid)) return;
    if (!(await askConfirm({ title: `Afficher la classe de ${g.niveau} ?`, text: `Vous allez voir les élèves, les contenus et les devoirs de votre classe de ${g.niveau}.`, ok: `Afficher ${g.niveau}` }))) return;
    S.tg = g.gid; render();
  },
  async switch(t) {
    const k = S.children.find((x) => x.id === t.dataset.id); if (!k || k.id === active()?.id) return;
    if (!(await askConfirm({ title: `Afficher ${k.prenom} ?`, text: `Vous allez voir les leçons, les devoirs et les résultats de ${k.prenom} (${k.niveau}).`, ok: `Afficher ${k.prenom}` }))) return;
    S.activeId = k.id; localStorage.setItem('mc_active', S.activeId); S.subject = null; render();
  },
  tab(t) {
    S.hist = []; S.tab = t.dataset.id; S.subject = null; setError(''); render(); window.scrollTo(0, 0);
    const c = active();
    if (S.tab === 'classe' && c?.classe?.pending && !needsVerify()) checkPending(c, true).catch(() => {});
  },
  openSubject(t) { pushHist(); S.subject = t.dataset.id; render(); window.scrollTo(0, 0); },
  back() { if (!goBack()) { S.subject = null; render(); } },
  addChild() { setError(''); S.modal = { type: 'child' }; render(); },
  editChild(t) { setError(''); S.modal = { type: 'child', id: t.dataset.id }; render(); },
  editRole() { setError(''); S.modal = { type: 'role' }; render(); },
  contentOpen(t) {
    const x = findContent(t.dataset.id); if (!x) return;
    const inModal = S.modal?.type === 'content'; pushHist();
    S.modal = { type: 'content', item: x, pages: x.priv ? x.pages : null, pushed: true, canBack: inModal && !!t.dataset.from }; render();
  },
  contentBack() { if (!goBack()) { S.modal = null; render(); } },
  hwSubject(t) { pushHist(); S.modal = null; S.tab = 'home'; S.subject = t.dataset.id; render(); window.scrollTo(0, 0); },
  lessonLink(t) {
    const c = active(); if (!c) return; const tok = t.dataset.t; const m = norm(tok).replace(/\s+/g, ' ').match(/^([a-z]+)\s*(\d+)$/);
    const pat = m ? new RegExp(`\\b${m[1]}\\s*(?:n°\\s*|no\\s*)?${m[2]}\\b`) : null;
    const pool = contentsFor(c, classGid(c)).filter((k) => !isHw(k) && (!(k.niveaux || []).length || k.niveaux.includes(c.niveau)));
    const score = (k) => (!pat ? 0 : pat.test(norm(`${k.title} ${k.precision || ''}`)) ? 2 : pat.test(norm((k.text || '').slice(0, 600))) ? 1 : 0);
    const best = pool.map((k) => [score(k), k]).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0]?.[1];
    pushHist();
    if (best) { S.modal = { type: 'content', item: best, pages: best.priv ? best.pages : null, pushed: true, canBack: true }; render(); return; }
    S.modal = null; S.tab = 'home'; S.subject = t.dataset.m || 'francais'; render(); window.scrollTo(0, 0);
    toast(`Pas encore de leçon « ${tok} » dans la classe. Tu peux l'ajouter ici.`);
  },
  hwView(t) { S.hwView = t.dataset.v; render(); },
  hwSubFilter(t) { S.hwSub = t.dataset.id || null; render(); },
  calNav(t) { const [y, m] = (S.calMonth || todayISO().slice(0, 7)).split('-').map(Number); const d = new Date(y, m - 1 + Number(t.dataset.d), 1); S.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; S.calDay = null; render(); },
  calDay(t) { S.calDay = t.dataset.d; render(); },
  async contentPages() {
    const m = S.modal; try { m.pages = await B.getPages(m.item.gid, m.item.id, m.item.nPages || 0); } catch { toast('Pages indisponibles'); return; } render();
  },
  async contentDel() {
    const x = S.modal.item;
    if (!(await askConfirm({ title: 'Supprimer ce contenu ?', text: x.priv ? 'Il sera retiré de cet appareil.' : x.aud === 'kids' ? 'Il sera retiré pour toutes les familles concernées.' : 'Il sera retiré pour toute la classe.', ok: 'Valider' }))) return;
    try { if (x.priv) { await delDoc(x.id); S.docs = null; } else { await B.deleteContent(x.gid, x); dropContents(x.gid); } toast('Supprimé'); } catch (e) { toast('Suppression impossible : ' + frError(e)); }
    render();
  },
  playStart(t) {
    S.hist = [];
    const c = active(); const id = t.dataset.id; const p = progOf(c, id); const serie = seriesPour(c.niveau).find((x) => x.id === id);
    const base = { childId: c.id, serie: id, key: id, mode: 'train', meta: { ic: serie.ic, nom: serie.nom, ctx: '🔢 Mathématiques · exercices de calcul' }, t0: Date.now(), fb: null };
    if (p && !p.done && p.niveau === c.niveau && p.answers?.length) S.play = { ...base, seed: p.seed, items: makeSerie(id, c.niveau, p.seed), i: p.answers.length, answers: p.answers };
    else { const seed = (Date.now() % 1000000) + 1; S.play = { ...base, seed, items: makeSerie(id, c.niveau, seed), i: 0, answers: [] }; }
    render(); window.scrollTo(0, 0);
  },
  // Exercices ou évaluation générés à partir du texte d'un contenu (ou de toutes les leçons d'une matière)
  evStart() {
    const v = document.getElementById('evsrc')?.value || ''; if (!v) return;
    const [k, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
    actions.genStart({ dataset: { mode: 'eval', ...(k === 'sub' ? { sub: id } : { id }) } });
  },
  genStart(t) {
    S.hist = [];
    const c = active(); if (!c) return; const mode = t.dataset.mode === 'eval' ? 'eval' : 'train';
    const src = genSource(c, t.dataset); if (!src) return;
    const key = `g:${src.key}:${mode}`; const p = progOf(c, key); const n = mode === 'eval' ? 20 : 10;
    const resume = p && !p.done && p.answers?.length;
    const seed = resume ? p.seed : (Date.now() % 1000000) + 1;
    const items = generate(src.text, { seed, n });
    if (items.length < 3) { toast('Pas assez de matière dans ce texte pour créer des questions.'); return; }
    S.modal = null;
    S.play = { childId: c.id, serie: key, key, mode, src: { ...t.dataset }, seed, items, i: resume ? Math.min(p.answers.length, items.length) : 0, answers: resume ? p.answers : [], fb: null, t0: Date.now(),
      meta: { ic: mode === 'eval' ? '🎯' : '✏️', nom: (mode === 'eval' ? 'Évaluation : ' : '') + src.title, ctx: ctxOf(t.dataset, src) } };
    render(); window.scrollTo(0, 0);
  },
  showAns() { if (S.play?.fb) { S.play.fb.show = true; render(); } },
  revWork() { S.play.review = true; render(); window.scrollTo(0, 0); },
  revBack() { S.play.review = false; render(); window.scrollTo(0, 0); },
  revShow(t) { S.play.shown = { ...(S.play.shown || {}), [t.dataset.k]: true }; render(); },
  playQuit() { S.play = null; render(); },
  playAgain() { const P = S.play; S.play = null; if (P.src) actions.genStart({ dataset: P.src }); else actions.playStart({ dataset: { id: P.serie } }); },
  async playNext() { S.play.i += 1; S.play.fb = null; const fin = S.play.i >= S.play.items.length; render(); if (fin) await playSave(true); },
  playDirect() { S.direct = !S.direct; if (S.play) S.play.vals = null; render(); },
  async playCmp(t) { await playAnswer(t.dataset.v); },
  async playOpt(t) { const it = S.play.items[S.play.i]; await playAnswer(it.opts[Number(t.dataset.k)]); },
  async docOpen(t) {
    const d = await getDoc(t.dataset.id); if (!d) return toast('Document introuvable sur cet appareil');
    const url = URL.createObjectURL(d.blob); const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = d.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  async docDone(t) { const d = await getDoc(t.dataset.id); if (!d) return; d.done = !d.done; await putDoc(d); S.docs = null; render(); },
  async docDel(t) {
    const d = await getDoc(t.dataset.id); if (!d) return;
    if (!(await askConfirm({ title: 'Retirer ce document ?', text: `« ${d.title} » sera supprimé de cet appareil. Vous pourrez le rajouter plus tard.`, ok: 'Valider' }))) return;
    await delDoc(d.id); S.docs = null; render();
  },
  testOn() { localStorage.setItem('mc_test', '1'); location.reload(); },
  testOff() { localStorage.removeItem('mc_test'); location.reload(); },
  async testReset() {
    if (!(await askConfirm({ title: 'Remettre à zéro ?', text: 'Les données de test (élèves fictifs, avancées) seront recréées. Vos vraies données ne sont pas touchées.', ok: 'Valider' }))) return;
    LB.resetTest(); localStorage.removeItem('mc_active'); location.reload();
  },
  async teacherOpen(t) {
    const tc = S.profile.teacher; const n = t.dataset.n;
    const g = await B.openTeacherGroup({ teacher: tc, niveau: n, annee: curYear, label: `${teacherName(tc)} (enseignant)` });
    const teacherGroups = { ...(S.profile.teacherGroups || {}), [`${curYear}_${n}`]: { groupId: g.groupId, code: g.code } };
    await B.saveProfile({ teacherGroups }); S.profile = { ...S.profile, teacherGroups }; render(); toast(`Classe de ${n} ouverte ✅`);
  },
  async teacherShare(t) {
    const g = S.profile.teacherGroups?.[`${curYear}_${t.dataset.n}`]; if (!g) return;
    const text = `Retrouvez les leçons et devoirs de la classe de ${teacherName(S.profile.teacher)} (${t.dataset.n}) dans l'application Aide scolaire - École des Sablons : ${SHARE_URL}`;
    await shareOrCopy({ title: 'Aide scolaire - École des Sablons', text }, text);
  },
  async notifs() {
    const before = seenAt();
    S.modal = { type: 'notifs', seenBefore: before }; render();
    S.profile = { ...S.profile, notifSeen: Date.now() };
    try { await B.saveProfile({ notifSeen: S.profile.notifSeen }); } catch { /* sans gravité */ }
    paintBadges();
  },
  notifGo(t) {
    if (t.dataset.child) { S.activeId = t.dataset.child; localStorage.setItem('mc_active', S.activeId); }
    S.modal = null; S.tab = t.dataset.go || 'home'; S.subject = null; render(); refreshAlerts();
  },
  closeModal() { const m = S.modal; if (m?.pushed && S.hist.length) { history.back(); return; } S.modal = null; setError(''); if (m?.type === 'confirm') m.resolve(false); render(); },
  confirmYes() { const m = S.modal; S.modal = null; render(); if (m?.type === 'confirm') m.resolve(true); },
  overlay(t, e) { if (e.target === t && S.modal?.type !== 'import') actions.closeModal(); },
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
    const c = active(); if (!c.classe || !confirm('Quitter cette classe ?')) return;
    const gid = c.classe.groupId;
    await saveChild({ ...c, classe: null }); await leaveGroupIfUnused(gid, c.id); render();
  },
  async joinSame() {
    const c = active(); const j = S.join; if (!j) return;
    let r;
    try { r = await B.requestJoin(j.g.code, labelFor({ ...c, initiale: j.init }), kidKey(c.prenom, j.init)); }
    catch (err) { if (err?.code === 'kid-gone') { await startJoin(c, j.g, j.init); return; } throw err; }
    await saveChild({ ...c, initiale: j.init, classe: { groupId: r.groupId, code: r.code, pending: true } });
    S.join = null; render(); toast('Demande envoyée au premier parent inscrit pour cet enfant.');
  },
  joinOther() { const j = S.join; if (!j) return; j.step = 'letters'; j.n = j.init.length <= 1 ? 3 : j.init.length + 2; setError(''); render(); },
  joinCancel() { S.join = null; setError(''); render(); },
  async checkJoin() { const c = active(); await checkPending(c, false); },
  async cancelJoin() {
    const c = active(); const gid = c.classe.groupId;
    await saveChild({ ...c, classe: null }); await leaveGroupIfUnused(gid, c.id); render(); toast('Demande annulée');
  },
  async approve(t) { await B.approve(t.dataset.g, t.dataset.u); await loadGroup(t.dataset.g); toast('Parent accepté ✅'); },
  async reject(t) { await B.reject(t.dataset.g, t.dataset.u); await loadGroup(t.dataset.g); toast('Demande refusée'); },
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
    'permission-denied': 'Accès refusé : vérifiez que votre adresse mail est vérifiée et que les règles Firestore sont publiées.',
  };
  return m[e?.code] || e?.message || 'Erreur inconnue.';
}

/* ---------- événements ---------- */
const RO_BLOCKED = new Set(['addChild', 'editChild', 'delChild', 'playStart', 'playAgain', 'yearUp', 'yearStay', 'leaveClass', 'teacherOpen', 'docDone', 'docDel', 'contentDel', 'joinSame', 'joinOther', 'approve', 'reject', 'cancelJoin', 'hwDone', 'hwWrite', 'genStart', 'evStart', 'playDirect']);
$app.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-a]');
  if (!t) return;
  const fn = actions[t.dataset.a];
  if (!fn) return;
  if (ro() && RO_BLOCKED.has(t.dataset.a)) return toast('Année passée : consultation seule');
  try { await fn(t, e); } catch (err) { toast(frError(err)); }
});

async function importFiles(files) {
  const c = active(); const pdfs = files.filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  if (!pdfs.length) return toast('Choisissez des fichiers PDF.');
  const ok = await askConfirm({ title: `Enregistrer ${pdfs.length} fichier${pdfs.length > 1 ? 's' : ''} ?`,
    text: `Pour ${c.prenom} (${c.niveau}, mathématiques). Les fichiers restent privés, sur cet appareil : ils ne sont ni envoyés en ligne, ni partagés avec les autres parents.`, ok: 'Valider' });
  if (!ok) return;
  let n = 0;
  for (const f of pdfs) {
    const info = describeFile(f.name);
    await putDoc({ id: `${S.user.uid}:${c.niveau}:${info.title}`, owner: S.user.uid, niveau: c.niveau, matiere: 'maths', name: f.name, title: info.title, order: info.order, size: f.size, blob: f, done: false, addedAt: Date.now() });
    n += 1;
  }
  S.docs = null; toast(`${n} document${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}`); render();
}

// Cases des opérations posées : un chiffre par case, passage automatique à la suivante (les unités d'abord)
$app.addEventListener('input', (e) => {
  const t = e.target; if (!t.matches?.('input.in[data-id]')) return;
  t.value = t.value.replace(/\D/g, '').slice(-1);
  if (t.closest('.rc') && t.value) t.readOnly = true; // retenue écrite : un appui la barre, un double appui l'efface
  if (S.play) { S.play.vals = { ...(S.play.vals || {}), [t.dataset.id]: t.value }; }
  const n = Number(t.dataset.seq || 0);
  queueMicrotask(updateGuide);
  if (t.value && n > 0) { const nx = $app.querySelector(`input.in[data-seq="${n + 1}"]`); if (nx) nx.focus(); else $app.querySelector('form[data-form=playAnswer] button[type=submit]')?.focus(); }
});
// Pavé de chiffres : remplace le clavier du téléphone dans les cases
$app.addEventListener('focusin', (e) => { if (e.target.matches?.('input.in')) { S.padCell = e.target; updateGuide(); } });
$app.addEventListener('pointerdown', (e) => { if (e.target.closest?.('.pad')) e.preventDefault(); });
$app.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-pad]'); if (!b) return;
  const f = $app.querySelector('form[data-form=playAnswer]'); if (!f) return;
  const k = b.dataset.pad; const t = S.padCell && f.contains(S.padCell) ? S.padCell : f.querySelector('input.in[data-seq="1"]'); if (!t) return;
  const unlock = () => { t.readOnly = false; t.closest('.rc')?.classList.remove('st'); };
  if (k === 'next') { const nx = f.querySelector(`input.in[data-seq="${Number(t.dataset.seq || 0) + 1}"]`) || f.querySelector('button[type=submit]'); nx?.focus(); return; }
  if (k === 'del') {
    let tt = t;
    if (t.value === '' && Number(t.dataset.seq) > 1) { const pv = f.querySelector(`input.in[data-seq="${Number(t.dataset.seq) - 1}"]`); if (pv) { tt = pv; pv.focus(); } }
    tt.readOnly = false; tt.closest('.rc')?.classList.remove('st'); tt.value = ''; if (S.play) S.play.vals = { ...(S.play.vals || {}), [tt.dataset.id]: '', [tt.dataset.id + '~']: '' }; updateGuide(); return;
  }
  unlock(); t.value = k; t.dispatchEvent(new Event('input', { bubbles: true }));
});
// Retenues sur le côté : un appui sur un chiffre écrit le barre (ou enlève la barre) ; un double appui l'efface
$app.addEventListener('click', (e) => {
  const i = e.target.closest?.('.rc input.in'); if (!i || !i.value) return;
  const w = i.closest('.rc'); const on = w.classList.toggle('st'); if (S.play) S.play.vals = { ...(S.play.vals || {}), [i.dataset.id + '~']: on ? '1' : '' };
});
$app.addEventListener('dblclick', (e) => {
  const i = e.target.closest?.('.rc input.in'); if (!i) return;
  const w = i.closest('.rc'); w.classList.remove('st'); i.value = ''; i.readOnly = false; i.focus();
  if (S.play) S.play.vals = { ...(S.play.vals || {}), [i.dataset.id]: '', [i.dataset.id + '~']: '' };
});
$app.addEventListener('keydown', (e) => {
  const t = e.target; if (e.key !== 'Backspace' || !t.matches?.('input.in[data-id]') || t.value) return;
  const n = Number(t.dataset.seq || 0); if (n > 1) { const pv = $app.querySelector(`input.in[data-seq="${n - 1}"]`); if (pv) { e.preventDefault(); pv.focus(); pv.select?.(); } }
});
$app.addEventListener('change', async (e) => {
  if (e.target.classList?.contains('impfile')) {
    const d = e.target.dataset; const files = [...e.target.files]; e.target.value = '';
    startImport(files, importCtx(d)); return;
  }
  if (e.target.closest('form[data-form=importSave]')) {
    const f = e.target.closest('form');
    if (e.target.id === 'i-mat' || e.target.closest('.lvls')) fillDomaines(f);
    if (e.target.id === 'i-kind') { const hw = ['devoir', 'eval'].includes(e.target.value); const w = f.querySelector('#i-pour-wrap'); if (w) w.hidden = !hw; const l = f.querySelector('#i-liens-wrap'); if (l) l.hidden = !hw || !f.querySelector('input[name=lien]'); }
    if (e.target.name === 'dest') { const w = f.querySelector('#i-kids-wrap'); const mine = f.querySelectorAll('input[name=kidown]').length > 1; if (w) w.hidden = e.target.value !== 'kids' || !mine; const h = f.querySelector('#i-kids-hint'); if (h) h.hidden = e.target.value !== 'kids'; }
    return;
  }
  if (e.target.id === 'docfile') { importFiles([...e.target.files]); e.target.value = ''; return; }
  if (e.target.id === 'acct' && S.testMode) {
    const sel = e.target; const next = sel.value; const label = sel.options[sel.selectedIndex].text; const cur = LB.getAcct();
    sel.value = cur;
    if (!(await askConfirm({ title: 'Changer de profil ?', text: `Vous allez passer sur « ${label} ». Rien n'est enregistré en ligne.`, ok: 'Changer de profil' }))) return;
    LB.switchAcct(next); localStorage.removeItem('mc_active'); location.reload(); return;
  }
  if (e.target.id === 'g-ens') { const n = document.getElementById('g-new'); if (n) n.hidden = e.target.value !== '__new'; }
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
      S.mailEmail = email; S.mailPw = pw; S.busy = true; S.notice = ''; setError(''); render();
      try {
        const r = await B.loginEmail(email, pw, S.needConfirm ? pw2 : '');
        S.busy = false;
        if (r !== 'confirm') S.mailPw = '';
        if (r === 'confirm') { S.needConfirm = true; setError(''); }
        if (r === 'created') {
          sendVerify();
        }
        render();
      } catch (err) { S.busy = false; setError(frError(err)); render(); }
    } else if (kind === 'role') {
      const role = f.querySelector('input[name=role]:checked')?.value;
      const roleAutre = f.querySelector('#r-autre').value.trim();
      if (!role) return;
      if (role === 'enseignant' && !(isTeacherMail() && S.user.verified)) return;
      if (role === 'autre' && !roleAutre) { setError('Précisez votre lien avec l\'enfant (grand-parent, tuteur…).', 'role'); render(); return; }
      const p = { role, roleAutre: role === 'autre' ? roleAutre : '', prenom: fmtPrenom(f.querySelector('#r-prenom').value) };
      await B.saveProfile(p); S.profile = { ...S.profile, ...p };
      S.modal = null; setError(''); render();
    } else if (kind === 'child') {
      const prenom = fmtPrenom(f.querySelector('#c-prenom').value);
      const nomComplet = fmtNom(f.querySelector('#c-nom')?.value);
      const letters = f.querySelector('#c-init').value.replace(/[^\p{L}]/gu, '') || nomComplet.replace(/[^\p{L}]/gu, '').slice(0, 3);
      const niveau = f.querySelector('#c-niveau').value;
      const avatar = f.querySelector('input[name=avatar]:checked')?.value || AVATARS[0];
      const fail = (m) => { const e = f.querySelector('#c-err'); e.textContent = m; e.hidden = false; };
      if (!prenom) return fail('Écrivez le prénom de l\'enfant.');
      if (letters.length < 2) return fail('Écrivez les 3 premières lettres du nom de famille.');
      if (!NIVEAUX.includes(niveau)) return fail('Choisissez un niveau scolaire élémentaire : CP, CE1, CE2, CM1 ou CM2.');
      let initiale = fmtInit(letters.slice(0, 3));
      if (nomComplet && plain(nomComplet).slice(0, 3) !== plain(initiale).slice(0, 3)) return fail('Le nom complet doit commencer par les 3 lettres indiquées ci-dessus.');
      const id = f.dataset.id;
      if (id) {
        const c = S.children.find((k) => k.id === id);
        if (c.initiale && c.initiale.length > 3 && fmtInit(c.initiale).slice(0, 3) === initiale) initiale = c.initiale;
        const changed = c.niveau !== niveau;
        const hist = (c.historique || []).map((h) => (h.annee === curYear ? { ...h, niveau } : h));
        if (!hist.some((h) => h.annee === curYear)) hist.push({ annee: curYear, niveau });
        const old = c.classe;
        await saveChild({ ...c, prenom, initiale, nomComplet, niveau, avatar, classe: changed ? null : c.classe, historique: hist, anneeScolaire: c.anneeScolaire === curYear || changed ? curYear : c.anneeScolaire });
        if (changed && old) await leaveGroupIfUnused(old.groupId, c.id);
        toast('Modifications enregistrées');
      } else {
        const saved = await saveChild({ prenom, initiale, nomComplet, niveau, avatar, anneeScolaire: curYear, historique: [{ annee: curYear, niveau }], classe: null });
        S.activeId = saved.id; localStorage.setItem('mc_active', saved.id);
        toast(`Bienvenue ${prenom} !`);
      }
      S.modal = null; setError(''); render();
    } else if (kind === 'importSave') {
      collectImport(f); const v = IMP.vals;
      const fail = (m) => { const e = f.querySelector('#i-err'); e.textContent = m; e.hidden = false; };
      if (!v.title) return fail('Donnez un titre.');
      if (v.text.trim().length < 3 && !(v.withPages && IMP.pages.length)) return fail('Le texte est vide : écrivez ou collez le contenu.');
      if (!v.niveaux.length) return fail('Choisissez au moins un niveau.');
      if (IMP.ctx.teacher && !v.groupsAll.length && !v.pick.length) return fail('Choisissez au moins une classe ou un élève.');
      if (!IMP.ctx.teacher && v.dest === 'kids' && ownKids(IMP.ctx.gid).length > 1 && !v.kidsOwn.length) return fail('Choisissez au moins un enfant.');
      const nbPick = v.pick ? v.pick.length : 0;
      const who = IMP.ctx.teacher ? `sera visible par les parents de ${v.groupsAll.length ? (v.groupsAll.length > 1 ? 'toutes les classes cochées' : 'toute la classe') : ''}${v.groupsAll.length && nbPick ? ' et de ' : ''}${nbPick ? nbPick + ' élève' + (nbPick > 1 ? 's' : '') + ' choisi' + (nbPick > 1 ? 's' : '') : ''}.`
        : v.dest === 'classe' ? 'sera visible par tous les parents et l\'enseignant(e) de la classe.' : v.dest === 'kids' ? 'sera visible par votre famille (vous et l\'autre parent) et l\'enseignant(e).' : 'restera sur cet appareil.';
      const ok = await askConfirm({ title: IMP.ctx.teacher || v.dest !== 'moi' ? 'Partager ce contenu ?' : 'Enregistrer pour vous ?', text: `« ${v.title} » (${v.niveaux.join(', ')}) ${who}`, ok: 'Valider' });
      if (!ok) { S.modal = { type: 'import', stage: 'review' }; render(); return; }
      await saveImport();
    } else if (kind === 'playAnswer') {
      if (f.querySelector('.pg')) {
        const it = S.play.items[S.play.i]; const g = gridOf(it); const vals = readVals(f);
        if (!g || !complete(g, vals)) { toast('Remplis toutes les cases des chiffres du résultat.'); return; }
        await playAnswer(answerFrom(g, vals), vals); return;
      }
      const v = f.querySelector('#pa').value; if (!v.trim()) return;
      await playAnswer(v);
    } else if (kind === 'createClass') {
      const c = active();
      const fail = (m) => { const e = f.querySelector('#g-err'); e.textContent = m; e.hidden = false; };
      const sel = f.querySelector('#g-ens').value;
      if (!sel) return fail('Choisissez l\'enseignant(e) dans la liste.');
      try {
        let teacher;
        if (sel === '__new') {
          const genre = f.querySelector('#t-genre').value;
          const nom = fmtPrenom(f.querySelector('#t-nom').value);
          const prenom = fmtPrenom(f.querySelector('#t-prenom').value);
          if (!['Monsieur', 'Madame'].includes(genre)) return fail('Choisissez Monsieur ou Madame.');
          if (!nom) return fail('Écrivez le nom de famille de l\'enseignant(e).');
          if (!prenom) return fail('Écrivez le prénom de l\'enseignant(e).');
          const niveaux = [...new Set([c.niveau, ...[...f.querySelectorAll('.lvls input:checked')].map((i) => i.value)])]
            .sort((a, b) => NIVEAUX.indexOf(a) - NIVEAUX.indexOf(b));
          teacher = await B.registerTeacher({ genre, nom, prenom, niveaux });
          S.teachers = null;
        } else teacher = S.teachers.find((t) => t.id === sel);
        const found = await B.findClass({ niveau: c.niveau, teacher, annee: S.year });
        if (found) { await startJoin(c, found, c.initiale); return; }
        const g = await B.createGroup({ niveau: c.niveau, teacher, annee: S.year, label: labelFor(c), childKey: childKeyOf(c) });
        await saveChild({ ...c, classe: g }); setError(''); render(); toast('Classe enregistrée ✅');
      } catch (err) { fail(frError(err)); }
    } else if (kind === 'teacherSetup') {
      const fail = (m) => { const e = f.querySelector('#ts-err'); e.textContent = m; e.hidden = false; };
      const genre = f.querySelector('#t-genre').value;
      const nom = fmtPrenom(f.querySelector('#t-nom').value);
      const prenom = fmtPrenom(f.querySelector('#t-prenom').value);
      const niveaux = [...f.querySelectorAll('.lvls input:checked')].map((i) => i.value);
      if (!['Monsieur', 'Madame'].includes(genre)) return fail('Choisissez Monsieur ou Madame.');
      if (!nom) return fail('Écrivez votre nom de famille.');
      if (!prenom) return fail('Écrivez votre prénom.');
      if (!niveaux.length) return fail('Cochez au moins un niveau.');
      try {
        const t = await B.registerTeacher({ genre, nom, prenom, niveaux, mine: true });
        const teacher = { id: t.id, genre, nom, prenom, niveaux: t.niveaux };
        await B.saveProfile({ teacher }); S.profile = { ...S.profile, teacher }; S.tab = 'classe'; render();
      } catch (err) { fail(frError(err)); }
    } else if (kind === 'teacherAdd') {
      const add = [...f.querySelectorAll('.lvls input:checked')].map((i) => i.value);
      if (!add.length) { const e = f.querySelector('#ta-err'); e.textContent = 'Cochez au moins un niveau.'; e.hidden = false; return; }
      const tc = S.profile.teacher;
      try {
        const t = await B.registerTeacher({ genre: tc.genre, nom: tc.nom, prenom: tc.prenom, niveaux: add, mine: true });
        const teacher = { ...tc, niveaux: NIVEAUX.filter((n) => t.niveaux.includes(n) || tc.niveaux.includes(n)) };
        await B.saveProfile({ teacher }); S.profile = { ...S.profile, teacher }; toast('Classe ajoutée'); render();
      } catch (err) { const e = f.querySelector('#ta-err'); e.textContent = frError(err); e.hidden = false; }
    } else if (kind === 'joinLetters') {
      const c = active(); const j = S.join; if (!j) return;
      const letters = f.querySelector('#g-let').value.trim().replace(/[^\p{L}]/gu, '');
      if (letters.length < 2 || kidKey(c.prenom, letters) === kidKey(c.prenom, j.init)) {
        setError(`Écrivez les ${j.n} premières lettres du nom de famille.`, 'letters'); render(); return;
      }
      try { await startJoin(c, j.g, fmtInit(letters)); }
      catch (err) { setError(frError(err), 'letters'); render(); }
    }
  } catch (err) { S.busy = false; toast(frError(err)); render(); }
});

boot();

// Au retour dans l'application (après avoir cliqué sur le lien du mail), on revérifie tout seul
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !S.ready || !needsVerify()) return;
  try { S.user = await B.refreshUser(); if (!needsVerify()) { render(); toast('Adresse confirmée ✅'); } } catch { /* sans gravité */ }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshAlerts(); });
setInterval(() => { if (document.visibilityState === 'visible') refreshAlerts(); }, 120000);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.modal) actions.closeModal(); });
