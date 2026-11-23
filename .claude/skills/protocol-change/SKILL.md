---
name: protocol-change
description: Ajoute ou modifie un message du protocole WebSocket web ↔ bridge (BridgeEvent, AppCommand) ou un modèle partagé, de bout en bout - types dans packages/shared, version, émission côté bridge, traitement côté web, tests, trace sur l'issue.
argument-hint: <n° d'issue> <description du changement>
---

# /protocol-change

Entrée : `$ARGUMENTS` (numéro de l'issue concernée + changement souhaité). Pas d'issue ⇒
`/issue-new` d'abord.

## Étapes

1. **Design** — agent `architect`, avec le texte de l'issue et le changement souhaité. Il
   renvoie les types exacts, l'impact web / bridge, et si `PROTOCOL_VERSION` doit changer
   (changement non rétrocompatible : suppression / renommage d'un message ou d'un champ requis).
2. **Trace** — poster la proposition de l'architecte en commentaire sur l'issue (avec le pied
   de page Claude Code).
3. **Types** — appliquer dans `packages/shared/src/contracts/protocol.ts` (DTO) ou
   `packages/shared/src/domain/` (shared kernel), incrémenter `PROTOCOL_VERSION`
   (`packages/shared/src/domain/connection.ts`) si nécessaire, puis `pnpm typecheck` pour lister
   les points à adapter.
4. **Bridge** — agent `bridge-engineer` : émettre / traiter le message, valider les entrées
   reçues de l'app.
5. **Web** — agent `web-engineer` : traiter / émettre le message côté navigateur (état,
   affichage). Étapes 4 et 5 en parallèle.
6. **Tests** — agent `qa-tester` : test de sérialisation / aller-retour du message et cas
   invalides rejetés.
7. **README** — si un message visible par l'utilisateur ou un comportement de compatibilité
   change, mettre à jour la documentation.
8. `/verify`, puis reprendre le flux de `/work-issue` (cocher les cases de l'issue).
