/**
 * Tests de types de la lecture compilée d'un composant React (#153, protocole v15) : mode de
 * lecture `compiled` sur `deliverable.read`, raisons d'échec `unsupported_import` et
 * `compile_error`, bornes partagées. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import {
  DELIVERABLE_READ_MODES,
  MAX_COMPILE_ERROR_LENGTH,
  MAX_COMPILED_COMPONENT_BYTES,
  MAX_DELIVERABLE_READ_BYTES,
  MAX_IMPORT_SPECIFIER_LENGTH,
  MAX_REACT_COMPONENT_SOURCE_BYTES,
  REACT_COMPONENT_EXTENSIONS,
  REACT_COMPONENT_MODULES,
  type DeliverableReadMode,
  type ReactComponentModule,
} from "../domain";
import type {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  REACT_COMPONENT_PROTOCOL_VERSION,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  DeliverableAccessFailure,
} from "./protocol";
import type { REACT_COMPONENT_PROTOCOL_VERSION as CONTRACT_REACT_COMPONENT_PROTOCOL_VERSION } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type DeliverableRead = Extract<AppCommand, { type: "deliverable.read" }>;
type DeliverableReveal = Extract<AppCommand, { type: "deliverable.reveal" }>;
type DeliverableFailed = Extract<BridgeEvent, { type: "deliverable.failed" }>;
type DeliverableChunk = Extract<BridgeEvent, { type: "deliverable.chunk" }>;

export type ReactComponentContractTypeTests = [
  // Protocole v15 ou plus : ajout pur, négocié ; plage ouverte dès v12.
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14>,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof REACT_COMPONENT_PROTOCOL_VERSION, 15>>,
  Expect<Equal<typeof CONTRACT_REACT_COMPONENT_PROTOCOL_VERSION, 15>>,
  // Les fonctions plus anciennes gardent leur version d'introduction.
  Expect<Equal<typeof CLAUDE_USAGE_PROTOCOL_VERSION, 14>>,
  // Aucune nouvelle commande ni nouvel événement : un mode sur la lecture existante.
  Expect<
    Equal<
      Extract<AppCommandType, `deliverable.${string}`>,
      "deliverable.read" | "deliverable.reveal"
    >
  >,
  Expect<
    Equal<
      Extract<BridgeEventType, `deliverable.${string}`>,
      "deliverable.chunk" | "deliverable.failed" | "deliverable.revealed"
    >
  >,
  Expect<Equal<Extract<AppCommandType, `component.${string}`>, never>>,
  // Mode de lecture : facultatif (absent = `raw`), sur la lecture seulement.
  Expect<Equal<DeliverableReadMode, "raw" | "compiled">>,
  Expect<Equal<(typeof DELIVERABLE_READ_MODES)[number], DeliverableReadMode>>,
  Expect<Equal<keyof DeliverableRead, "type" | "requestId" | "workingDirectory" | "path" | "mode">>,
  Expect<Equal<DeliverableRead["mode"], DeliverableReadMode | undefined>>,
  Expect<Equal<keyof DeliverableReveal, "type" | "requestId" | "workingDirectory" | "path">>,
  // Le bundle passe par les morceaux existants : forme inchangée, toujours sans type MIME.
  Expect<Equal<keyof DeliverableChunk, "type" | "requestId" | "seq" | "total" | "bytes" | "data">>,
  // Erreurs typées de la compilation.
  Expect<Equal<Extract<DeliverableAccessFailure, "unsupported_import">, "unsupported_import">>,
  Expect<Equal<Extract<DeliverableAccessFailure, "compile_error">, "compile_error">>,
  Expect<
    Equal<keyof DeliverableFailed, "type" | "requestId" | "reason" | "bytes" | "module" | "message">
  >,
  Expect<Equal<DeliverableFailed["module"], string | undefined>>,
  Expect<Equal<DeliverableFailed["message"], string | undefined>>,
  // Composants : extensions et bibliothèques admises, listes fermées.
  Expect<Equal<(typeof REACT_COMPONENT_EXTENSIONS)[number], "jsx" | "tsx">>,
  Expect<
    Equal<
      ReactComponentModule,
      "react" | "react/jsx-runtime" | "react-dom" | "react-dom/client" | "lucide-react" | "recharts"
    >
  >,
  Expect<Equal<(typeof REACT_COMPONENT_MODULES)[number], ReactComponentModule>>,
];

export const reactComponentContractValues = {
  compiled: {
    type: "deliverable.read",
    requestId: "r1",
    workingDirectory: "site",
    path: "src/Tableau.tsx",
    mode: "compiled",
  } satisfies AppCommand,
  raw: {
    type: "deliverable.read",
    requestId: "r2",
    workingDirectory: "site",
    path: "son/jingle.mp3",
    mode: "raw",
  } satisfies AppCommand,
  // Lecture d'avant v15 : sans mode, toujours valide.
  legacy: {
    type: "deliverable.read",
    requestId: "r3",
    workingDirectory: "site",
    path: "notes.docx",
  } satisfies AppCommand,
  unsupportedImport: {
    type: "deliverable.failed",
    requestId: "r1",
    reason: "unsupported_import",
    module: "axios",
  } satisfies BridgeEvent,
  compileError: {
    type: "deliverable.failed",
    requestId: "r1",
    reason: "compile_error",
    message: 'ligne 12, colonne 5 : Expected "}" but found ")"',
  } satisfies BridgeEvent,
  bundleTooLarge: {
    type: "deliverable.failed",
    requestId: "r1",
    reason: "too_large",
    bytes: 6_000_000,
  } satisfies BridgeEvent,
  modes: DELIVERABLE_READ_MODES satisfies readonly DeliverableReadMode[],
  extensions: REACT_COMPONENT_EXTENSIONS satisfies readonly string[],
  modules: REACT_COMPONENT_MODULES satisfies readonly string[],
  bounds: [
    MAX_REACT_COMPONENT_SOURCE_BYTES,
    MAX_COMPILED_COMPONENT_BYTES,
    MAX_COMPILE_ERROR_LENGTH,
    MAX_IMPORT_SPECIFIER_LENGTH,
  ] satisfies number[],
  // Un bundle tient dans la borne de lecture : le réassemblage du web reste valable.
  bundleFitsRead: (MAX_COMPILED_COMPONENT_BYTES <= MAX_DELIVERABLE_READ_BYTES) satisfies boolean,
};

export const reactComponentCommandRejections: AppCommand[] = [
  {
    type: "deliverable.read",
    requestId: "r",
    workingDirectory: "site",
    path: "a.tsx",
    // @ts-expect-error mode inconnu (le bridge répond `invalid_request`)
    mode: "jsx",
  },
  {
    type: "deliverable.reveal",
    requestId: "r",
    workingDirectory: "site",
    path: "a.tsx",
    // @ts-expect-error « Voir dans le dossier » n'a pas de mode
    mode: "compiled",
  },
  {
    type: "deliverable.read",
    requestId: "r",
    workingDirectory: "site",
    path: "a.mp4",
    // @ts-expect-error pas de plage : la lecture brute rend le fichier entier (au plus 20 Mio)
    offset: 0,
  },
];

export const reactComponentEventRejections: BridgeEvent[] = [
  // @ts-expect-error raison inconnue
  { type: "deliverable.failed", requestId: "r", reason: "network_import", module: "https://x" },
  {
    type: "deliverable.chunk",
    requestId: "r",
    seq: 0,
    total: 1,
    bytes: 0,
    data: "",
    // @ts-expect-error le mode n'est pas renvoyé : la réponse se rattache par `requestId`
    mode: "compiled",
  },
];
