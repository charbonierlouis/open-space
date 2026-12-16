import {
  addressDomain,
  suggestConnectorName,
  transportOfAddress,
} from "../domain/connector-address";
import type { OrganisationError } from "../domain/errors";
import { addTool, type ToolRef } from "../domain/tool";
import type { CompanyApiFailure } from "./company-api";
import type { ProbeAnswer, ToolProbeBridge } from "./tool-probe-bridge";
import type { ToolLinkBridge } from "./tool-link-bridge";
import type { ToolsApi } from "./tools-api";

/** Pourquoi l'adresse n'a pas pu être détectée : rien n'est ajouté. */
export type ProbeRefusal = Exclude<ProbeAnswer["outcome"], "open" | "oauth" | "key_required">;

/** Ce que la détection a appris d'une adresse. */
export type AddressDetection =
  | {
      readonly kind: "ready";
      readonly url: string;
      readonly transport: "http" | "sse";
      /** Nom proposé (annoncé par le serveur, sinon le domaine) ; l'utilisateur peut le changer. */
      readonly name: string;
      readonly domain: string | null;
      /** Le serveur demande la connexion par le service (OAuth) : la liaison s'ouvre dans le navigateur. */
      readonly signIn: boolean;
    }
  | {
      /** Le serveur exige une clé d'accès : elle se saisit sur l'ordinateur, via « Avancé ». */
      readonly kind: "key_required";
      readonly url: string;
      readonly transport: "http" | "sse";
      readonly name: string;
    }
  | { readonly kind: "refused"; readonly reason: ProbeRefusal };

export type AddressConnectOutcome =
  | { readonly kind: "connected"; readonly tool: ToolRef; readonly linkRequested: boolean }
  | Extract<AddressDetection, { kind: "key_required" | "refused" }>
  /** Refus du domaine (`addTool`) : nom vide ou déjà pris (`tool_exists`), adresse non conforme… */
  | { readonly kind: "rejected"; readonly error: OrganisationError }
  /** Refus ou panne de l'API des outils. */
  | { readonly kind: "failed"; readonly error: CompanyApiFailure };

export interface ConnectByAddressInput {
  readonly url: string;
  readonly name: string;
  readonly existing: readonly ToolRef[];
  /** Détection déjà faite pour cette adresse : elle n'est pas refaite (le budget de sondes est limité). */
  readonly detection?: AddressDetection;
}

/** Ce que l'écran utilise du cas d'usage. */
export type AddressConnector = Pick<AddConnectorByAddress, "detect" | "connect">;

/**
 * Cas d'usage (#194) : ajouter un connecteur hors liste à partir de son adresse. Le bridge détecte
 * le transport et le besoin d'OAuth ; selon l'issue, on ajoute puis DEMANDE la liaison (`oauth`,
 * `open`), on renvoie vers la clé d'accès (`key_required`) ou on refuse sans rien ajouter. Même
 * validation du domaine (`addTool`) que le formulaire « Avancé ».
 */
export class AddConnectorByAddress {
  constructor(
    private readonly probe: ToolProbeBridge,
    private readonly tools: Pick<ToolsApi, "add">,
    private readonly bridge: Pick<ToolLinkBridge, "link">,
  ) {}

  async detect(rawUrl: string): Promise<AddressDetection> {
    const url = rawUrl.trim();
    if (url === "") return { kind: "refused", reason: "invalid" };
    const answer = await this.probe.probe(url);
    switch (answer.outcome) {
      case "open":
        return {
          kind: "ready",
          url,
          transport: answer.transport,
          name: suggestConnectorName(answer.serverName, url),
          domain: addressDomain(url),
          signIn: false,
        };
      case "oauth":
        return {
          kind: "ready",
          url,
          transport: answer.transport ?? transportOfAddress(url),
          name: suggestConnectorName(undefined, url),
          domain: addressDomain(url),
          signIn: true,
        };
      case "key_required":
        return {
          kind: "key_required",
          url,
          transport: answer.transport ?? transportOfAddress(url),
          name: suggestConnectorName(undefined, url),
        };
      default:
        return { kind: "refused", reason: answer.outcome };
    }
  }

  async connect(input: ConnectByAddressInput): Promise<AddressConnectOutcome> {
    const detection = input.detection ?? (await this.detect(input.url));
    if (detection.kind !== "ready") return detection;
    const draft = {
      kind: "connector",
      name: input.name,
      transport: detection.transport,
      url: detection.url,
    } as const;
    const valid = addTool(input.existing, draft);
    if (!valid.ok) return { kind: "rejected", error: valid.error };
    const added = await this.tools.add(draft);
    if (!added.ok) return { kind: "failed", error: added.error };
    return { kind: "connected", tool: added.value, linkRequested: this.bridge.link(added.value) };
  }
}
