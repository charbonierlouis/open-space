import { MAX_PERMISSION_MESSAGE_LENGTH, type BridgeEvent } from "@open-space/shared/contracts";
import type { AssignTask } from "../../application/assign-task";
import type { DecideCeo } from "../../application/decide-ceo";
import type { CheckTools } from "../../application/check-tools";
import type { InterruptAgent } from "../../application/interrupt-agent";
import type { LinkTool } from "../../application/link-tool";
import type { ListProjects } from "../../application/list-projects";
import type { RespondToPermission } from "../../application/respond-to-permission";
import type { ParseResult } from "./command-parser";
import { truncate } from "./truncate";

export interface CommandDispatcherDeps {
  assignTask: Pick<AssignTask, "execute">;
  interruptAgent: Pick<InterruptAgent, "execute">;
  respondToPermission: Pick<RespondToPermission, "execute">;
  listProjects: Pick<ListProjects, "execute">;
  decideCeo: Pick<DecideCeo, "execute" | "reject">;
  linkTool: Pick<LinkTool, "execute">;
  checkTools: Pick<CheckTools, "execute">;
}

/** Ce que l'on sait de la connexion qui envoie la commande. */
export interface ConnectionContext {
  /** Origine de la page, déjà vérifiée à l'établissement de la connexion. */
  origin: string;
}

/**
 * Aiguille les commandes d'une connexion authentifiée vers les cas d'usage. Les erreurs
 * adressées à l'émetteur seul (commande invalide, demande inconnue) passent par `reply`.
 */
export class CommandDispatcher {
  constructor(private readonly deps: CommandDispatcherDeps) {}

  dispatch(
    parsed: ParseResult,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext = { origin: "origine inconnue" },
  ): void {
    if (!parsed.ok) {
      reply({
        type: "error",
        message: `commande invalide : ${parsed.error}`,
        ...(parsed.taskId ? { taskId: parsed.taskId } : {}),
      });
      return;
    }
    const command = parsed.command;
    switch (command.kind) {
      case "hello":
      case "pair":
        reply({ type: "error", message: "déjà authentifié" });
        return;
      case "listProjects": {
        // Instantané adressé à l'émetteur seul : uniquement des noms.
        const { names, truncated } = this.deps.listProjects.execute();
        reply({ type: "projects.listed", projects: names.map((name) => ({ name })), truncated });
        return;
      }
      case "decideCeo":
        // Asynchrone (jusqu'à CEO_DECISION_TIMEOUT_MS) : les issues passent par les événements.
        void this.deps.decideCeo.execute(command.request);
        return;
      case "decideCeoInvalid":
        this.deps.decideCeo.reject(command.requestId, command.taskId, command.message);
        return;
      case "assign":
        this.deps.assignTask.execute(command.command);
        return;
      case "interrupt":
        this.deps.interruptAgent.execute(command.agentId);
        return;
      case "linkTool":
        // Une DEMANDE : l'accord se donne dans le terminal du bridge, jamais ici.
        this.deps.linkTool.execute(command.tool, context.origin);
        return;
      case "checkTools":
        reply({ type: "tools.checked", tools: this.deps.checkTools.execute(command.tools) });
        return;
      case "respond": {
        // Raison de refus : texte libre non fiable transmis à l'agent, coupé (limite de transport).
        const message = command.message
          ? truncate(command.message, MAX_PERMISSION_MESSAGE_LENGTH).value
          : undefined;
        // Inconnue ou déjà résolue : erreur à l'émetteur.
        if (!this.deps.respondToPermission.execute(command.requestId, command.allow, message)) {
          reply({
            type: "error",
            message: "demande de permission inconnue ou déjà résolue",
            requestId: command.requestId,
          });
        }
        return;
      }
    }
  }
}
