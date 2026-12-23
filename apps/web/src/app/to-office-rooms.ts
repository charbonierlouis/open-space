import type { OfficeRoomInput } from "@/features/office-scene/domain/floor-plan";
import type { Agent } from "@/features/organisation/domain/agent";
import type { Office } from "@/features/organisation/domain/office";

/**
 * Traduit l'Organisation (bureaux et agents recrutés) en modèle d'entrée de la scène : une pièce
 * par bureau (à son emplacement, avec son ambiance ; le bureau du CEO est marqué `ceo`, #89), ses agents comme occupants dans l'ordre de recrutement. Vit dans `src/app` car la
 * composition est le seul endroit qui connaît les deux bounded contexts (qui, eux, s'ignorent).
 */
export function toOfficeRooms(
  offices: readonly (Pick<Office, "id" | "name" | "seats" | "slot" | "ambiance"> &
    Partial<Pick<Office, "kind">>)[],
  agentsByOffice: Readonly<
    Record<
      string,
      | readonly (Pick<Agent, "id" | "appearance"> & Partial<Pick<Agent, "kind" | "name">>)[]
      | undefined
    >
  >,
  /** Agents qui pilotent un navigateur : leur poste porte l'indicateur d'écran partagé. */
  sharingScreen: ReadonlySet<string> = new Set(),
): OfficeRoomInput[] {
  return offices.map((office) => ({
    id: office.id,
    ...(office.kind === "ceo" ? { kind: "ceo" as const } : {}),
    name: office.name,
    seats: office.seats,
    slot: { x: office.slot.x, y: office.slot.y },
    ambiance: office.ambiance,
    occupants: (agentsByOffice[office.id] ?? []).map((agent) => ({
      id: agent.id,
      ...(agent.name === undefined ? {} : { name: agent.name }),
      color: agent.appearance.color,
      ...(agent.kind === "ceo" ? { ceo: true as const } : {}),
      ...(sharingScreen.has(agent.id) ? { sharingScreen: true } : {}),
    })),
  }));
}
