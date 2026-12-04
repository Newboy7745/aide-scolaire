// Données de base : niveaux, matières, domaines, avatars, année scolaire
export const NIVEAUX = ['CP', 'CE1', 'CE2', 'CM1', 'CM2'];

export const AVATARS = ['🦊', '🐼', '🦁', '🐯', '🐸', '🦄', '🐙', '🚀'];

// Année scolaire : elle change au 1er août (ex. août 2026 -> "2026-2027")
export function anneeScolaire(d = new Date()) {
  const y = d.getFullYear();
  const debut = d.getMonth() >= 7 ? y : y - 1;
  return `${debut}-${debut + 1}`;
}

// Première année scolaire de l'application ; les années passées restent consultables
export const FIRST_YEAR = '2026-2027';
export function anneesDisponibles(cur = anneeScolaire()) {
  const out = []; for (let y = Number(FIRST_YEAR.slice(0, 4)); y <= Number(cur.slice(0, 4)); y++) out.push(`${y}-${y + 1}`);
  return out.reverse();
}

export function niveauSuivant(niveau) {
  const i = NIVEAUX.indexOf(niveau);
  return i >= 0 && i < NIVEAUX.length - 1 ? NIVEAUX[i + 1] : null;
}

// niveauMin : indice dans NIVEAUX à partir duquel le domaine apparaît
export const SUBJECTS = [
  {
    id: 'francais', nom: 'Français', emoji: '📖', couleur: '#E8553D',
    domaines: [
      { nom: 'Lecture', niveauMin: 0 },
      { nom: 'Grammaire', niveauMin: 0 },
      { nom: 'Conjugaison', niveauMin: 0 },
      { nom: 'Orthographe', niveauMin: 0 },
      { nom: 'Vocabulaire', niveauMin: 0 },
      { nom: 'Dictée', niveauMin: 0 },
      { nom: 'Écriture et rédaction', niveauMin: 0 },
    ],
  },
  {
    id: 'maths', nom: 'Mathématiques', emoji: '🔢', couleur: '#1F7AE0',
    domaines: [
      { nom: 'Nombres et calculs', niveauMin: 0 },
      { nom: 'Calcul posé (opérations)', niveauMin: 0 },
      { nom: 'Fractions', niveauMin: 2 },
      { nom: 'Nombres décimaux', niveauMin: 3 },
      { nom: 'Géométrie', niveauMin: 0 },
      { nom: 'Grandeurs et mesures', niveauMin: 0 },
      { nom: 'Problèmes', niveauMin: 0 },
    ],
  },
  {
    id: 'histoire', nom: 'Histoire', emoji: '🏛️', couleur: '#8E5B2B',
    domaines: [{ nom: 'Leçons d\'histoire', niveauMin: 0 }],
  },
  {
    id: 'geographie', nom: 'Géographie', emoji: '🌍', couleur: '#2E9E6B',
    domaines: [{ nom: 'Leçons de géographie', niveauMin: 0 }],
  },
  {
    id: 'sciences', nom: 'Sciences', emoji: '🔬', couleur: '#7B4FD0',
    domaines: [
      { nom: 'Le vivant', niveauMin: 0 },
      { nom: 'La matière', niveauMin: 0 },
      { nom: 'Objets techniques', niveauMin: 0 },
      { nom: 'La Terre et l\'espace', niveauMin: 0 },
    ],
  },
  {
    id: 'anglais', nom: 'Anglais', emoji: '🇬🇧', couleur: '#D6336C',
    domaines: [{ nom: 'Vocabulary and lessons', niveauMin: 0 }],
  },
  {
    id: 'emc', nom: 'EMC', emoji: '🤝', couleur: '#E69B00',
    domaines: [{ nom: 'Enseignement moral et civique', niveauMin: 0 }],
  },
  {
    id: 'arts', nom: 'Arts et musique', emoji: '🎨', couleur: '#C2255C',
    domaines: [{ nom: 'Arts plastiques et musique', niveauMin: 0 }],
  },
  {
    id: 'autres', nom: 'Autres', emoji: '♟️', couleur: '#5C6B7A',
    domaines: [{ nom: 'Échecs, EPS et autres', niveauMin: 0 }],
  },
];

// Matières par ordre alphabétique
SUBJECTS.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

export function domainesPour(subject, niveau) {
  const i = Math.max(0, NIVEAUX.indexOf(niveau));
  return subject.domaines.filter((d) => d.niveauMin <= i).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}
