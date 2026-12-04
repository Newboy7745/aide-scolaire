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

// Enseignants : le mode enseignant est réservé aux adresses de ce domaine (vérifié aussi dans les règles Firestore)
export const TEACHER_DOMAIN = '@ac-orleans-tours.fr';
// Mode test administrateur : empreinte (SHA-256) de l'adresse autorisée. Aucun mot de passe n'est jamais stocké ici.
export const ADMIN_HASHES = ['1d79cc4e93bccfa4cfd5f1416defe3fa983650038d5141f094007b9d6de4c8df'];
