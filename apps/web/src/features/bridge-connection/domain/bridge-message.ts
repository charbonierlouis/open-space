/**
 * Messages que le canal transporte sans les interpréter : le contexte de connexion ne connaît que
 * leur enveloppe (`type`). Leur contenu est affaire des contextes qui s'y abonnent, chacun avec sa
 * propre couche anti-corruption.
 */
export interface InboundBridgeMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

/** Message à transmettre au bridge ; construit par la couche anti-corruption d'un autre contexte. */
export interface OutboundBridgeMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}
