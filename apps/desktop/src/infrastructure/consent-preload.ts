// Préchargement de la fenêtre d'accord (#156) : compilé en CommonJS (`dist/consent-preload.cjs`), le
// seul format qu'accepte un préchargement en bac à sable. Toute la logique est dans
// `consent-bridge-api.ts` (testée) ; ce fichier ne fait que la brancher sur Electron.
import { contextBridge, ipcRenderer } from "electron";
import { exposeConsentApi } from "./consent-bridge-api";

exposeConsentApi(contextBridge, ipcRenderer);
