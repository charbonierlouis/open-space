/**
 * Shared kernel d'Open Space (`@open-space/shared/domain`) : concepts du langage ubiquitaire que
 * le web et le bridge nomment à l'identique. Uniquement des types et des constantes, sans
 * dépendance ; n'importe jamais `contracts/` (voir docs/architecture.md).
 */
export * from "./ids";
export * from "./sessions";
export * from "./permissions";
export * from "./skills";
export * from "./organisation";
export * from "./agent-actions";
export * from "./agent-questions";
export * from "./task-message";
export * from "./task-pause";
export * from "./tools";
export * from "./claude-connectors";
export * from "./claude-desktop-connectors";
export * from "./tool-discovery";
export * from "./browser";
export * from "./ceo";
export * from "./agent-chat";
export * from "./deliverables";
export * from "./usage";
export * from "./connection";
