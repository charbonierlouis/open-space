---
name: next-issue
description: Choisit la prochaine issue GitHub à implémenter (ouverte, non bloquée, sans PR en cours) et propose de la lancer avec /work-issue. À utiliser quand on demande « on fait quoi maintenant ? » ou pour enchaîner le backlog.
argument-hint: "[label pour filtrer, ex. bridge]"
---

# /next-issue

Filtre optionnel : `$ARGUMENTS` (un label, ex. `bridge`, `3d`, `mvp`).

Opérations GitHub : outils MCP GitHub ; à défaut, CLI `gh`. Dépôt `charbonierlouis/open-space`.

## Étapes

1. Lister les issues **ouvertes** (filtrées par label si fourni) et les PR ouvertes.
2. Écarter :
   - les issues qui ont déjà une PR ouverte qui les référence (`Closes #n`, `#n` dans le titre ou
     la branche) ;
   - les issues assignées à quelqu'un d'autre que l'utilisateur ;
   - les issues dont une dépendance (`Dépend de #n`, ou ordre logique évident : ex. le bridge
     CLI #2 avant l'Agent SDK #3) est encore ouverte ;
   - les issues `[Post-MVP]` / `enhancement` tant qu'il reste des issues `mvp`.
3. Classer le reste : `mvp` d'abord, puis les fondations (`setup`, `bridge`, `backend`) avant
   l'UI qui en dépend, puis le plus petit numéro.
4. Présenter les **3 meilleures candidates** (lien complet, labels, pourquoi maintenant, agent
   qui s'en chargera) et recommander la première.
5. Proposer de lancer `/work-issue <n>`.
