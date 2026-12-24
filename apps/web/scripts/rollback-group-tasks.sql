-- Retour arrière des tâches confiées à un groupe (#415), à lancer AVANT de remettre en ligne une version
-- qui ne connaît pas les groupes. Elle ne saurait pas répartir une tâche « à faire » sans agent : ces
-- tâches retournent au backlog, où l'utilisateur les confie à un agent. Les tâches déjà prises par un
-- agent, à valider ou terminées ne changent pas. Une étape de workflow confiée à un groupe (#417) n'a pas
-- besoin d'être reprise ici : l'ancienne version met cette exécution en pause (on l'arrête) et
-- signale le workflow « à réparer » (on y choisit un agent). Les colonnes et les tables ajoutées restent : l'ancienne
-- version les ignore. Peut être relancé sans risque.
UPDATE tasks
   SET status = 'backlog', failure = NULL, attempt_id = NULL, attempt_claimed_at = NULL, updated_at = now()
 WHERE group_id IS NOT NULL AND agent_id IS NULL AND status = 'todo';
