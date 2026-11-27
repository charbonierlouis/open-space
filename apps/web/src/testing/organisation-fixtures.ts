import type { Agent } from "@/features/organisation/domain/agent";
import type { ActivityEntry } from "@/features/organisation/domain/activity";
import type { Office } from "@/features/organisation/domain/office";
import type { Task } from "@/features/organisation/domain/task";

/** Entités de test valides (littéraux : les tests de dépôts ne passent pas par les fabriques). */
export const officeFixture = (override: Partial<Office> = {}): Office => ({
  id: "office-1",
  name: "Open Space",
  workingDirectory: "open-space",
  seats: 3,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood",
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const agentFixture = (override: Partial<Agent> = {}): Agent => ({
  id: "agent-1",
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "Tu es Ada.",
  allowedTools: ["Read", "Grep"],
  toolApproval: "auto_read_only",
  model: "",
  officeId: "office-1",
  appearance: { color: "#aabbcc" },
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const taskFixture = (override: Partial<Task> = {}): Task => ({
  id: "task-1",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: "office-1",
  agentId: "agent-1",
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  attempt: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const activityFixture = (override: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: "entry-1",
  at: 1,
  kind: "office.opened",
  officeId: null,
  agentId: null,
  taskId: null,
  message: "Bureau ouvert : Open Space",
  ...override,
});
