import type { Object3D } from "three";

interface Offset {
  x: number;
  y: number;
  z: number;
}

interface Anchored {
  readonly object: Object3D;
  readonly grounded: boolean;
}

/**
 * Ce qui suit un agent loin de son poste (#345) : sa bulle, sa zone de clic, l'anneau de sélection. Leur
 * place (poste) reste une donnée de React ; le décalage est écrit ici à chaque image de la marche,
 * sans rendu React ni allocation.
 */
export interface AgentAnchors {
  /** `grounded` : suit au sol, sans s'élever quand l'agent se lève. Renvoie le détachement. */
  attach(agentId: string, object: Object3D, options?: { grounded?: boolean }): () => void;
  /** Décalage de l'agent par rapport à sa chaise. */
  move(agentId: string, x: number, y: number, z: number): void;
}

const place = ({ object, grounded }: Anchored, { x, y, z }: Offset): void => {
  object.position.set(x, grounded ? 0 : y, z);
};

export function createAgentAnchors(): AgentAnchors {
  const anchored = new Map<string, Set<Anchored>>();
  const offsets = new Map<string, Offset>();
  return {
    attach(agentId, object, { grounded = false } = {}) {
      const entry = { object, grounded };
      let entries = anchored.get(agentId);
      if (!entries) {
        entries = new Set();
        anchored.set(agentId, entries);
      }
      entries.add(entry);
      const offset = offsets.get(agentId);
      if (offset) place(entry, offset);
      return () => void anchored.get(agentId)?.delete(entry);
    },
    move(agentId, x, y, z) {
      let offset = offsets.get(agentId);
      if (!offset) {
        offset = { x: 0, y: 0, z: 0 };
        offsets.set(agentId, offset);
      }
      offset.x = x;
      offset.y = y;
      offset.z = z;
      for (const entry of anchored.get(agentId) ?? []) place(entry, offset);
    },
  };
}
