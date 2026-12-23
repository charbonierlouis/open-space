-- Migration de données (#272), sans changement de schéma : les agents recrutés avant #271 ont leur
-- prénom écrit en dur. Seul le nom de la première phrase « Tu es <nom actuel>, » devient {{nom}}.
-- Préfixe exact (jamais un motif) : un agent renommé, suffixé (« Rose (2) ») ou au prompt réécrit
-- n'est pas touché, et rejouer la migration ne change rien.
-- À appliquer APRÈS le déploiement de #271, qui sait remplacer {{nom}}.
UPDATE "agents"
SET "system_prompt" = 'Tu es {{nom}},' || substring("system_prompt" FROM char_length('Tu es ' || "name" || ',') + 1)
WHERE "kind" = 'hired'
  AND left("system_prompt", char_length('Tu es ' || "name" || ',')) = 'Tu es ' || "name" || ',';
