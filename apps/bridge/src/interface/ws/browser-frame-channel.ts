import {
  MAX_BROWSER_FRAME_HEIGHT,
  MAX_BROWSER_FRAME_WIDTH,
  MAX_BROWSER_URL_LENGTH,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import type { BrowserFrameChannel } from "../../application/ports/browser-frame-channel";
import type { BrowserFrame } from "../../domain/browser/frame";
import { truncate } from "./truncate";

/** Ce que le serveur WebSocket sait faire pour une connexion précise. */
export interface ConnectionSender {
  sendTo(connectionId: string, event: BridgeEvent): void;
  isCongested(connectionId: string): boolean;
}

/**
 * Adapter du port `BrowserFrameChannel` : une image devient un message `browser.frame` envoyé à la
 * SEULE connexion visée (ni diffusion, ni publieur d'événements, donc ni journal ni serveur).
 * Le serveur n'existe qu'après le cœur : il est fourni à la demande.
 */
export class ServerBrowserFrameChannel implements BrowserFrameChannel {
  constructor(private readonly sender: ConnectionSender) {}

  isCongested(watcherId: string): boolean {
    return this.sender.isCongested(watcherId);
  }

  send(watcherId: string, frame: BrowserFrame): void {
    this.sender.sendTo(watcherId, {
      type: "browser.frame",
      agentId: frame.agentId,
      taskId: frame.taskId,
      seq: frame.seq,
      data: frame.data,
      width: Math.min(frame.width, MAX_BROWSER_FRAME_WIDTH),
      height: Math.min(frame.height, MAX_BROWSER_FRAME_HEIGHT),
      url: truncate(frame.url, MAX_BROWSER_URL_LENGTH).value,
      timestamp: frame.timestamp,
    });
  }
}
