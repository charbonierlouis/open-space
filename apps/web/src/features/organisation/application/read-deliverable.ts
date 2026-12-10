import { MAX_DELIVERABLE_READ_BYTES, type DeliverableKind } from "@open-space/shared/domain";
import {
  deliverableKindOf,
  deliverableMimeOf,
  isInjectableScript,
  isSensitiveDeliverablePath,
  readModeFor,
  type TaskDeliverable,
} from "../domain/deliverable";
import { err, ok, type Result } from "../domain/result";
import type { DeliverableAccess, DeliverableAccessError } from "./deliverable-access";

/** Ce dont les cas d'usage ont besoin d'un livrable : où il est, et la taille connue du serveur. */
export type DeliverableRef = Pick<TaskDeliverable, "workingDirectory" | "path" | "bytes">;

/**
 * Composant React compilé par le bridge (#153) : le bundle JavaScript autonome (texte, déjà contrôlé :
 * ni `</script` ni `<!--`), ou la raison pour laquelle il n'a pas pu l'être. La source reste lisible
 * dans `DeliverableFile.data` (onglet Code).
 */
export type ComponentCompilation =
  | { readonly status: "compiled"; readonly bundle: string }
  | { readonly status: "failed"; readonly error: DeliverableAccessError };

/**
 * Contenu lu : type et MIME déduits de l'extension (jamais du contenu), octets bruts. `component`
 * n'existe que pour un `.jsx` / `.tsx` lu sur un bridge qui sait compiler (protocole 15).
 */
export interface DeliverableFile {
  readonly kind: DeliverableKind;
  readonly mime: string;
  readonly data: Uint8Array;
  readonly component?: ComponentCompilation;
}

/** Contexte d'une lecture. */
export interface ReadDeliverableOptions {
  /** Version du protocole négociée avec le bridge ; `null` hors connexion. */
  readonly protocolVersion?: number | null;
  /** Avancement de la réception du contenu (0 à 1). */
  readonly onProgress?: (fraction: number) => void;
  /** La source est lue : le bridge compile le composant (jusqu'à 20 s), puis envoie le bundle. */
  readonly onCompiling?: () => void;
}

/** Bundle UTF-8 injectable dans un `<script>`, sinon `corrupted`. */
function compilation(bytes: Uint8Array): ComponentCompilation {
  let bundle: string;
  try {
    bundle = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { status: "failed", error: { reason: "corrupted" } };
  }
  return isInjectableScript(bundle)
    ? { status: "compiled", bundle }
    : { status: "failed", error: { reason: "corrupted" } };
}

/**
 * Lit le contenu d'un livrable sur l'ordinateur. Les refus évidents (fichier sensible, taille connue
 * au-delà de l'aperçu) sont opposés sans interroger le bridge, qui les revérifie de toute façon. Un
 * `.jsx` / `.tsx` lu sur un bridge qui sait compiler (protocole 15) est lu deux fois : la source
 * (onglet Code, « Télécharger »), puis le bundle compilé, dont l'échec n'est pas celui de la lecture.
 */
export class ReadDeliverable {
  constructor(private readonly access: DeliverableAccess) {}

  async execute(
    deliverable: DeliverableRef,
    options: ReadDeliverableOptions = {},
  ): Promise<Result<DeliverableFile, DeliverableAccessError>> {
    if (isSensitiveDeliverablePath(deliverable.path)) return err({ reason: "sensitive" });
    if (deliverable.bytes > MAX_DELIVERABLE_READ_BYTES) {
      return err({ reason: "too_large", bytes: deliverable.bytes });
    }
    const location = {
      workingDirectory: deliverable.workingDirectory,
      path: deliverable.path,
    };
    const read = await this.access.read(location, {
      ...(options.onProgress && { onProgress: options.onProgress }),
    });
    if (!read.ok) return read;
    const file: DeliverableFile = {
      kind: deliverableKindOf(deliverable.path),
      mime: deliverableMimeOf(deliverable.path),
      data: read.value,
    };
    if (readModeFor(deliverable.path, options.protocolVersion) === "raw") return ok(file);
    options.onCompiling?.();
    const compiled = await this.access.read(location, {
      mode: "compiled",
      ...(options.onProgress && { onProgress: options.onProgress }),
    });
    return ok({
      ...file,
      component: compiled.ok
        ? compilation(compiled.value)
        : { status: "failed", error: compiled.error },
    });
  }
}

/** « Voir dans le dossier » : le bridge ouvre l'explorateur de fichiers à cet endroit. */
export class RevealDeliverable {
  constructor(private readonly access: DeliverableAccess) {}

  execute(deliverable: DeliverableRef): Promise<Result<void, DeliverableAccessError>> {
    if (isSensitiveDeliverablePath(deliverable.path)) {
      return Promise.resolve(err({ reason: "sensitive" }));
    }
    return this.access.reveal({
      workingDirectory: deliverable.workingDirectory,
      path: deliverable.path,
    });
  }
}
