import type { ActivityEntry } from "../../domain/activity";
import type { Agent } from "../../domain/agent";
import type { FloorSlot } from "../../domain/floor-slot";
import type { Office } from "../../domain/office";
import type { Task } from "../../domain/task";

// Entité → JSON camelCase, horodatages en ms epoch (comme le protocole). Chaque champ est listé :
// un champ ajouté plus tard à une entité n'est jamais exposé par accident.

export const slotDto = (slot: FloorSlot) => ({ x: slot.x, y: slot.y });

export const officeDto = (office: Office) => ({
  id: office.id,
  name: office.name,
  workingDirectory: office.workingDirectory,
  seats: office.seats,
  slot: slotDto(office.slot),
  ambiance: office.ambiance,
  createdAt: office.createdAt,
  updatedAt: office.updatedAt,
});

export const agentDto = (agent: Agent) => ({
  id: agent.id,
  name: agent.name,
  role: agent.role,
  systemPrompt: agent.systemPrompt,
  allowedTools: [...agent.allowedTools],
  toolApproval: agent.toolApproval,
  model: agent.model,
  officeId: agent.officeId,
  appearance: { color: agent.appearance.color },
  createdAt: agent.createdAt,
  updatedAt: agent.updatedAt,
});

export const taskDto = (task: Task) => ({
  id: task.id,
  title: task.title,
  description: task.description,
  status: task.status,
  officeId: task.officeId,
  agentId: task.agentId,
  result: task.result,
  resultTruncated: task.resultTruncated,
  failure: task.failure,
  usage: task.usage,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
});

export const activityDto = (entry: ActivityEntry) => ({
  id: entry.id,
  at: entry.at,
  kind: entry.kind,
  officeId: entry.officeId,
  agentId: entry.agentId,
  taskId: entry.taskId,
  message: entry.message,
});
