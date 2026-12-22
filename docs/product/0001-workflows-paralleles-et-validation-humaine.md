# Note de décision 0001 — Étapes en parallèle et validation humaine entre étapes

- **Statut** : proposée (issue #236) ; la fusion de cette note vaut validation par le fondateur
- **Date** : 2026-12-22

## Contexte

Un workflow enchaîne ses étapes une par une : travail, contrôle, boucles de correction bornées. Deux
évolutions ont été évoquées :

- **(a)** lancer plusieurs étapes en parallèle ;
- **(b)** attendre une validation humaine avant de passer à l'étape suivante.

**Aucun cas réel n'a été recueilli à ce jour.** L'issue en demandait deux ou trois (qui, quoi, à quelle
fréquence) : seul le fondateur ou un utilisateur peut les fournir, cette note n'en invente pas. Le
parcours connu (cadrage → développement → revue → QA) est séquentiel et déjà couvert.

## Ce que permet le modèle actuel

- Une exécution a **une** étape courante et **une** tentative (`currentStepId`, `currentAttemptId`, dans
  `apps/web/src/features/organisation/domain/workflow-run.ts`). La répartition, les verdicts et la
  reprise après coupure reposent sur cette unicité.
- L'état « en pause » existe, avec « Relancer » et « Arrêter ». Une routine dont le workflow est en pause
  l'affiche et saute ses échéances avec un motif lisible (#233).
- Sans rien construire, une validation humaine est déjà possible **à la fin** : la tâche passe « à
  valider ». Pour s'arrêter au milieu, on découpe en deux workflows et on lance le second après avoir
  validé le premier.

## Options

| Option               | Coût   | Risque principal                                                   | Réversible |
| -------------------- | ------ | ------------------------------------------------------------------ | ---------- |
| **1. Ne rien faire** | nul    | un besoin réel passe inaperçu                                      | oui        |
| 2. (b) seul          | M      | une attente humaine oubliée bloque une routine                     | oui        |
| 3. (a) + (b)         | L à XL | deux agents modifient les mêmes fichiers ; consommation multipliée | difficile  |

## Décision

**Option 1 : ne rien construire maintenant.** Le coût de l'attente est faible (un contournement existe),
celui d'un moteur parallèle inutile est élevé et durable.

Si un besoin est confirmé, l'ordre est imposé : **(b) d'abord**, (a) ensuite et seulement par des tâches
filles.

### Ce qui rouvrirait la décision

- **(b)** : au moins deux cas réels, récurrents, où découper en deux workflows ne convient pas.
- **(a)** : au moins deux cas réels où des branches **indépendantes** (sans fichiers communs) feraient
  gagner un temps que l'utilisateur juge important.

## Si (b) est confirmé : l'expérience visée

« Fausse porte » à tester sur papier avant de coder : dans l'éditeur, une étape de contrôle propose
« Vous » à la place d'un agent.

1. L'exécution arrive sur l'étape et attend. La carte de la tâche et la routine disent « En attente de
   vous : relire le cadrage ».
2. L'utilisateur lit le dernier résultat, puis choisit « C'est bon » ou « À corriger » avec une remarque.
3. Le choix suit les mêmes suites qu'un contrôle par un agent, limite de tours comprise.

Règles à respecter :

- étape unique conservée : un état d'attente du run, proche de « en pause », sans tentative en cours ;
- pour une routine, une attente se traite comme une pause : échéances sautées, avec leur propre motif ;
- « Arrêter le workflow » reste possible pendant l'attente ; aucun délai n'approuve à la place de
  l'utilisateur.

## Si (a) est confirmé : les conditions

Pas d'étapes parallèles dans une même exécution. Une branche devient une **tâche fille**, ce qui
réutilise la répartition, le suivi en direct et la validation existants.

Préalable : régler le **partage du dossier de travail** entre agents (un dossier isolé par branche, ou
des branches limitées à la lecture).

Règles d'échec à préciser dans les issues de réalisation :

- une branche échoue : les autres vont au bout, la jonction ne part pas, l'exécution se met en pause en
  nommant la branche ;
- jonction partielle : jamais automatique, l'utilisateur relance la branche ou arrête ;
- arrêt : il s'applique à toutes les branches ;
- consommation : affichée par branche et au total.

## Conséquences

- Aucune issue de réalisation n'est créée.
- Le modèle à étape unique reste une hypothèse sur laquelle le reste du code peut s'appuyer.
- Le recueil des cas réels reste ouvert : les noter en commentaire de #236 suffit à rouvrir la décision.
