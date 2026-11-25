import type { OfficeRoomInput } from "@/features/office-scene/domain/floor-plan";
import type { Agent } from "@/features/organisation/domain/agent";
import type { Office } from "@/features/organisation/domain/office";

/**
 * Traduit l'Organisation (bureaux et agents recrutés) en modèle d'entrée de la scène : une pièce
 * par bureau, ses agents comme occupants dans l'ordre de recrutement. Vit dans `src/app` car la
 * composition est le seul endroit qui connaît les deux bounded contexts (qui, eux, s'ignorent).
 */
export function toOfficeRooms(
  offices: readonly Pick<Office, "id" | "name" | "seats">[],
  agentsByOffice: Readonly<Record<string, readonly Pick<Agent, "id" | "appearance">[] | undefined>>,
): OfficeRoomInput[] {
  return offices.map((office) => ({
    id: office.id,
    name: office.name,
    seats: office.seats,
    occupants: (agentsByOffice[office.id] ?? []).map((agent) => ({
      id: agent.id,
      color: agent.appearance.color,
    })),
  }));
}
