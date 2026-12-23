# Mettre le site en production (#238)

## Décision : une branche `production`

Le site en production est le commit pointé par la branche `production`. Fusionner sur `main` ne met
rien en ligne : la mise en production est un geste à part, qui avance `production` en fast-forward
vers un commit de `main`.

**Pourquoi.** Vercel déployait `main` à chaque fusion, donc parfois avant la migration de base dont
le code avait besoin. Séparer les deux gestes permet de choisir l'ordre.

| Option                                           | Verdict                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| **Branche `production` avancée en fast-forward** | Retenue : aucun secret de plus, et la version en production se lit dans git |
| _Deploy hook_ Vercel appelé par un workflow      | Écartée : une URL secrète à garder, aucune trace dans git                   |
| `vercel deploy --prod` depuis un workflow        | Écartée : un jeton Vercel à droits larges dans GitHub                       |

Contrepartie : le site n'avance que si quelqu'un le décide. `git log origin/production..origin/main`
liste ce qui attend.

Jusqu'à la commande de #237, la mise en production est manuelle : voir le README, « Mettre le site en
production ».

## Bascule (une seule fois, par le propriétaire des comptes)

À faire à une heure de faible trafic, dans cet ordre. Rien de tout cela n'est fait par le dépôt.

1. **Créer la branche** sur le commit actuellement en production (Vercel → Deployments → déploiement
   « Current » → commit) :

   ```bash
   git fetch origin
   git push origin <sha>:refs/heads/production
   ```

2. **Protéger la branche** (section suivante) et vérifier que la base a déjà toutes les migrations de ce
   commit (requête du README, « Mettre le site en production »).
3. **Noter les variables** : Vercel → Settings → Environment Variables. Celles de « Production » sont
   rattachées à l'environnement ; vérifier qu'aucune variable « Preview » n'est limitée à une branche
   `production`.
4. **Changer la branche de production** : Vercel → Settings → Environments → Production → Branch
   Tracking → `production`.
5. **Contrôler** : la fusion suivante sur `main` ne crée qu'un aperçu ; une PR a toujours le sien.
6. **Faire une première mise en production sans migration**, et vérifier qu'un déploiement
   « Production » est bien créé pour ce commit et répond correctement (connexion, lecture de la base).
   C'est le point incertain : Vercel a déjà construit ce commit en aperçu depuis `main`, et sa
   documentation prévoit des cas où il réutilise un déploiement du même commit. Si rien ne part :
   Deployments → aperçu de ce commit → « Promote to Production », et regarder dans les réglages
   du projet si Vercel saute les projets non modifiés. Noter le résultat dans #237, qui en dépend.

## Protection de `production`

Deux rulesets, à créer une fois la branche en place (ou Settings → Rules → Rulesets → Import) :

```bash
gh api -X POST repos/charbonierlouis/open-space/rulesets --input .github/rulesets/production-historique.json
gh api -X POST repos/charbonierlouis/open-space/rulesets --input .github/rulesets/production-mise-a-jour.json
```

- `production-historique.json` : ni force-push ni suppression, **sans aucun contournement**.
- `production-mise-a-jour.json` : mise à jour réservée aux administrateurs du dépôt (`actor_id` 5),
  le temps de la procédure manuelle.

Ils sont séparés parce qu'un contournement vaut pour toutes les règles de son ruleset : dans un seul,
un administrateur pourrait aussi forcer la branche.

**Avec #237**, l'administrateur sera remplacé par le workflow dans le second ruleset. À vérifier à ce
moment-là : la documentation de GitHub ne dit pas si l'application GitHub Actions peut contourner un
ruleset sur un dépôt de compte personnel. Sinon, utiliser une clé de déploiement (`DeployKey`) dont la
clé privée est un secret de l'Environment `production`.

## Site avant app de bureau

Une app de bureau ne doit pas parler un protocole plus récent que le site en production. Le workflow
`desktop-release.yml` commence donc par `scripts/check-desktop-protocol.sh` : il refuse de publier si
`PROTOCOL_VERSION` du tag dépasse celle de `origin/production`, ou si l'une des deux est illisible.
Tant que la branche `production` n'existe pas, **aucune app de bureau ne peut être publiée**.

En cas de refus : mettre le site en production, puis relancer le workflow (même tag).

## Retour arrière

Vercel → Deployments → déploiement précédent → **Instant Rollback** (sur l'offre Hobby, seulement le
déploiement immédiatement précédent).

- **Aucun effet sur la base** : les migrations appliquées le restent. L'ancien code doit donc les
  tolérer (ajouter avant de supprimer).
- **Les mises en production suivantes sont suspendues** : Vercel n'attribue plus le domaine aux
  nouveaux déploiements. Pour reprendre, promouvoir un déploiement (« Manage » sur la tuile de
  production, ou `vercel promote`).
- **La branche `production` ne recule pas** : elle ne reflète plus le site en ligne, et le garde-fou
  du protocole non plus. Ne pas publier d'app de bureau avant d'avoir repris.
- Corriger ensuite par un `git revert` sur `main`, une mise en production, puis la promotion de ce
  nouveau déploiement (sans elle, il ne prend pas le domaine).
