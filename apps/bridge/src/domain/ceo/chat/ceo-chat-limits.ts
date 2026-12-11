/**
 * Nombre maximal de discussions avec le CEO en même temps sur le bridge (une par connexion au plus).
 * Indépendant de la décision du CEO (`ceo.decide`), de la capacité des agents et du snapshot.
 */
export const MAX_CEO_CHATS_PER_BRIDGE = 2;

/**
 * Longueur maximale d'un morceau de réponse (`ceo.delta.text`). Copie volontaire de
 * `MAX_CEO_DELTA_LENGTH` du contrat (le domaine n'importe pas les contrats) ; un test d'interface
 * vérifie qu'elles restent égales.
 */
export const MAX_CEO_DELTA_LENGTH = 1_000;
