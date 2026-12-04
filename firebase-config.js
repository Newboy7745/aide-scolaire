// À REMPLIR avec la configuration de votre projet Firebase (voir MODE_EMPLOI.md).
// Tant que apiKey commence par "COLLER", l'app fonctionne en mode test local (sans connexion).
export const CFG = {
  apiKey: 'COLLER_ICI',
  authDomain: 'COLLER_ICI',
  projectId: 'COLLER_ICI',
  appId: 'COLLER_ICI',
};

export const configured = !!CFG.apiKey && !String(CFG.apiKey).startsWith('COLLER');

// Lien court (TinyURL) utilisé par le bouton « Partager l'application »,
// pour que ni GitHub ni votre pseudo n'apparaissent. À créer vous-même sur tinyurl.com.
export const SHARE_URL = 'COLLER_ICI';
export const shareConfigured = /^https?:\/\//.test(SHARE_URL);
