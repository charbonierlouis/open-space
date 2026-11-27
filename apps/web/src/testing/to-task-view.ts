import type { Task, TaskView } from "@/features/organisation/domain/task";

/** Projection d'une tâche vers ce que voit l'utilisateur (sans la tentative) : réservée aux doubles de test. */
export function toTaskView({ attempt: _attempt, ...view }: Task): TaskView {
  void _attempt;
  return view;
}
