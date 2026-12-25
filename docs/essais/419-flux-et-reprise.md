# Essai #419 : entrée en flux et reprise de session

Essai du 25/12/2026 sur de vraies sessions (SDK 0.3.330, modèle haiku, Windows 11). Aucun code de production.

### Décision : pause **oui**

`interrupt()` puis `resume` garde le contexte et applique la garde du nouveau lancement. #422 et #423 restent au périmètre.

### Entrée en flux

| Cas                                               | Résultat                                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Message pendant un outil                          | Lu **au retour de l'outil**, dans le même tour (un seul résultat pour deux messages).             |
| Message juste avant la fin                        | Traité dans un second tour, avec son propre résultat.                                             |
| Flux fermé pendant un outil                       | La session finit et le message est pris en compte, mais l'outil de 9 s n'est rendu qu'après 35 s. |
| Premier message avec image (#339), puis un second | L'image est vue ; le second message est traité.                                                   |

- Un message portant un `uuid` produit des événements `command_lifecycle` (`command_uuid`, `state` : `queued`, `started`, `completed`). Capacité annoncée : `msg_lifecycle_v1`.
- **Quand fermer le flux** : à un résultat, seulement si tous les messages envoyés ont atteint au moins `started`. Compter les résultats ne convient pas.

### Reprise

- Même identifiant de session ; un code donné avant l'interruption est rappelé après.
- Un outil permis avant et interdit à la reprise est refusé.
- `interrupt()` produit un résultat `error_during_execution` **puis lève une erreur** : le bridge doit reconnaître sa propre pause pour ne pas déclarer la tâche en échec.
- ⚠️ La commande Bash interrompue a été **relancée** à la reprise : une action non répétable peut s'exécuter deux fois. À dire dans l'interface de pause.
- Interruption avant l'appel `Write` : aucun fichier partiel.
- Coût : environ 13 800 jetons relus du cache et 900 écrits (0,0013 $ avec haiku). Après une longue pause, le cache expire et le contexte est réécrit.

### Sécurité : mentions `@fichier`

Un message ajouté au flux avec `@chemin` **joint le fichier sans passer par un outil**, donc sans la garde : un fichier hors du dossier de travail a été lu. Avec `client_composed: true` sur un message envoyé entre deux tours, il n'est pas joint.

**Non vérifié** : `client_composed` sur un message lu pendant un tour (entre deux outils). La documentation du SDK indique que cette passe n'est pas concernée par l'option.

**Pour #420** : poser `client_composed: true` **et** neutraliser les `@` dans le texte. Hors périmètre, à vérifier : le prompt initial d'une tâche part sans ces précautions.

### Non mesuré

Demande d'autorisation en attente au moment de l'interruption ; interruption pendant un `Write` déjà lancé ; macOS et Linux.
