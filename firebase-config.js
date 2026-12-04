// À REMPLIR avec la configuration de votre projet Firebase (voir MODE_EMPLOI.md).
// Tant que apiKey commence par "COLLER", l'app fonctionne en mode test local (sans connexion).
export const CFG = {
  apiKey: 'AIzaSyBSaCkI3omHbLOQ80vtM8zW3_wfNpErMqI',
  authDomain: 'aide-scolaire-25e73.firebaseapp.com',
  projectId: 'aide-scolaire-25e73',
  appId: '1:513408499886:web:fd44ec3d9a02795c74ed3f',
};

export const configured = !!CFG.apiKey && !String(CFG.apiKey).startsWith('COLLER');

// Lien court (TinyURL) utilisé par le bouton « Partager l'application »,
// pour que ni GitHub ni votre pseudo n'apparaissent. À créer vous-même sur tinyurl.com.
export const SHARE_URL = 'https://tinyurl.com/aide-sablons';
export const shareConfigured = /^https?:\/\//.test(SHARE_URL);
