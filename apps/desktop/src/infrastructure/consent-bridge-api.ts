import { CONSENT_CHANNELS } from "./consent-channels";

/** Nom sous lequel la page voit l'API (`window.openSpaceConsent`). */
export const CONSENT_API_NAME = "openSpaceConsent";

/** Ce qu'on utilise de `contextBridge` et d'`ipcRenderer` (injecté : testable sans Electron). */
export interface ContextBridgeLike {
  exposeInMainWorld(name: string, api: object): void;
}
export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  send(channel: string, ...args: unknown[]): void;
}

/**
 * Préchargement minimal de la fenêtre d'accord : la page ne reçoit que trois fonctions, chacune liée
 * à un canal fixe. Ni `ipcRenderer`, ni Node, ni un canal choisi par la page.
 */
export function exposeConsentApi(contextBridge: ContextBridgeLike, ipc: IpcRendererLike): void {
  contextBridge.exposeInMainWorld(CONSENT_API_NAME, {
    load: () => ipc.invoke(CONSENT_CHANNELS.load),
    submit: (input: unknown) => ipc.invoke(CONSENT_CHANNELS.submit, input),
    cancel: () => ipc.send(CONSENT_CHANNELS.cancel),
  });
}
