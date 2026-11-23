---
name: ship
description: Livre le travail de l'issue en cours - commit conventionnel, push de la branche, pull request liée à l'issue (Closes #n) suivant le modèle du dépôt. À utiliser à la fin de /work-issue, une fois /verify vert.
argument-hint: <n° d'issue>
---

# /ship

Issue : `#$ARGUMENTS` (sinon la déduire du nom de branche `issue-<n>-…` ou du contexte ; si elle
reste inconnue, demander — pas de PR sans issue).

Opérations GitHub : outils MCP GitHub ; à défaut, CLI `gh`. Dépôt `charbonierlouis/open-space`.

## Étapes

1. **Préconditions** : `/verify` a passé sur l'état actuel ; `git status` ne contient aucun
   fichier sensible (`.env`, clés…) ni artefact de build.
2. **Commit** au format Conventional Commits, en français :
   - type : `feat`, `fix`, `refactor`, `test`, `docs`, `chore` ;
   - portée selon le dossier principal : `web`, `bridge`, `shared`, `3d`, `data`, `ci` ;
   - ex. `feat(bridge): serveur WebSocket localhost et appairage par token` ;
   - corps : liste des changements, puis `Closes #<n>`, puis les lignes d'attribution demandées
     par l'environnement.
3. **Push** : `git push -u origin <branche>` (réessayer en cas d'erreur réseau).
4. **PR** :
   - si une PR ouverte existe déjà pour cette branche **et** contient `Closes #<n>` pour cette
     même issue, la mettre à jour ; si elle ferme une autre issue, s'arrêter et demander à
     l'utilisateur (ne jamais mélanger deux issues dans une PR) ; sinon, en créer une ;
   - titre : titre de l'issue sans le préfixe entre crochets ni numéro (GitHub ajoute le numéro
     de la PR à la fusion), ex. `CLI local + connexion temps réel avec l'app` ;
   - corps : suivre `.github/pull_request_template.md` — `Closes #<n>`, ce qui change, critères
     d'acceptation de l'issue cochés avec leur preuve, vérifications faites ;
   - reprendre les labels de l'issue.
5. **Retour** : lien complet de la PR. Proposer de suivre la PR (CI, commentaires de relecture).
