import { ChooseDesktopDownload } from "../application/choose-desktop-download";
import { DetectBridge } from "../application/detect-bridge";
import { EnvBridgeEndpoint } from "../infrastructure/bridge-endpoint";
import { BrowserPlatformProbe } from "../infrastructure/browser-platform";
import { BroadcastLinkedSignal } from "../infrastructure/broadcast-linked-signal";
import { BrowserScheduler } from "../infrastructure/browser-scheduler";
import { BrowserVisibility } from "../infrastructure/browser-visibility";
import { BrowserWebSocketTransport } from "../infrastructure/browser-websocket-transport";

/** Racine de composition de l'écran de téléchargement : aucun accès au navigateur à la construction. */
export function composeDownloadApp() {
  return {
    chooseDesktopDownload: new ChooseDesktopDownload(new BrowserPlatformProbe()),
    detectBridge: new DetectBridge(
      new BrowserWebSocketTransport(),
      new BrowserScheduler(),
      new EnvBridgeEndpoint(),
      new BrowserVisibility(),
    ),
    linkedSignal: new BroadcastLinkedSignal(),
  };
}
