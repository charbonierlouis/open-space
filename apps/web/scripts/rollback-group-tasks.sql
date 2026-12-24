-- Retour arrière des tâches confiées à un groupe (#415), à lancer AVANT de remettre en ligne une version
-- qui ne connaît pas les groupes. Elle ne saurait pas répartir une tâche « à faire » sans agent : ces
-- tâches retournent au backlog, où l'utilisateur les confie à un agent. Les tâches déjà prises par un
-- agent, à valider ou terminées ne changent pas. Les colonnes et les tables ajoutées restent : l'ancienne
-- version les ignore. Peut être relancé sans risque.
UPDATE tasks
   SET status = 'backlog', failure = NULL, attempt_id = NULL, attempt_claimed_at = NULL, updated_at = now()
 WHERE group_id IS NOT NULL AND agent_id IS NULL AND status = 'todo';
