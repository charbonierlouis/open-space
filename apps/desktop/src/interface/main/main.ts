// Processus principal d'Electron : racine de composition de la coque de bureau. Seul endroit qui
// connaît tous les adapters. La coque n'a pas de fenêtre : une icône dans la barre de menus
// (macOS) ou la zone de notification (Windows), et le bridge dans un processus utilitaire.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
  utilityProcess,
} from "electron";
import electronUpdater from "electron-updater";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { BRIDGE_VERSION } from "open-space-bridge/version";
import { BridgeSupervisor } from "../../application/bridge-supervisor";
import { DesktopLifecycle } from "../../application/desktop-lifecycle";
import { MenuActions } from "../../application/menu-actions";
import { OpenOpenSpace } from "../../application/open-open-space";
import type { AppUpdater } from "../../application/ports/app-updater";
import { QuitShell } from "../../application/quit-shell";
import { UpdateApp } from "../../application/update-app";
import { ShellStore } from "../../application/shell-store";
import { packagedEsbuildBinaryPath } from "../../infrastructure/esbuild-binary-locator";
import { resolveClaudeBinary } from "../../infrastructure/claude-binary-locator";
import {
  ElectronAppQuitter,
  ElectronFolderPicker,
  ElectronLoginItems,
  ElectronNotifier,
  ElectronSingleInstance,
  ElectronSystemOpener,
  ElectronTrayView,
  SystemScheduler,
} from "../../infrastructure/electron-adapters";
import { ElectronAppUpdater } from "../../infrastructure/electron-app-updater";
import { ElectronConsentWindow } from "../../infrastructure/electron-consent-window";
import { ElectronBridgeProcess } from "../../infrastructure/electron-bridge-process";
import { FileLogger } from "../../infrastructure/file-logger";
import { JsonSettingsStore } from "../../infrastructure/json-settings-store";
import { shellPaths } from "../../infrastructure/shell-paths";
import { TerminalClaudeLogin } from "../../infrastructure/terminal-claude-login";

/** URL de l'app web : `OPEN_SPACE_WEB_URL`, sinon le site en ligne (empaquetée) ou le serveur local (développement). */
const PUBLISHED_WEB_URL = "https://open-space-nu.vercel.app";
const DEV_WEB_URL = "http://localhost:3000";
/**
 * Dossier Documents. Sous Linux sans dossiers XDG, Electron renvoie le dossier personnel lui-même
 * (refusé comme racine par le bridge) : on retombe alors sur `~/Documents`.
 */
function documentsDirectory(): string {
  const documents = app.getPath("documents");
  return documents === app.getPath("home") ? path.join(documents, "Documents") : documents;
}

/** Délai maximal de l'arrêt propre des sessions d'agents avant l'arrêt forcé. */
const STOP_TIMEOUT_MS = 8_000;

/**
 * Programme de mise à jour d'`electron-updater`, sur les Releases GitHub (`app-update.yml`, généré
 * par electron-builder à l'empaquetage, #81). En développement, la recherche rend « à jour ». Un
 * programme qui ne s'initialise pas ne doit jamais empêcher la coque de démarrer.
 */
function createAppUpdater(logger: FileLogger, beforeQuitAndInstall: () => void): AppUpdater {
  try {
    return new ElectronAppUpdater({
      // `electron-updater` est en CommonJS : l'import par défaut est le seul compatible ESM.
      autoUpdater: electronUpdater.autoUpdater,
      isPackaged: app.isPackaged,
      beforeQuitAndInstall,
    });
  } catch (error) {
    logger.error("Programme de mise à jour indisponible :", error);
    return { prepare: () => Promise.resolve({ kind: "failed" }), quitAndInstall: () => {} };
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
// Mêmes chemins en développement et dans l'archive asar de l'app empaquetée (#81).
const paths = shellPaths(here);

/**
 * Binaire Claude : celui embarqué dans les ressources de l'app empaquetée (#81), sinon celui du
 * paquet de plateforme du SDK (développement). `null` si introuvable.
 */
function claudeBinary(): string | null {
  return resolveClaudeBinary({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    platform: process.platform,
    arch: process.arch,
    resolve: (id) => {
      const sdkEntry = fileURLToPath(import.meta.resolve("@anthropic-ai/claude-agent-sdk"));
      return createRequire(sdkEntry).resolve(id);
    },
    exists: existsSync,
  });
}

async function main(): Promise<void> {
  // Pas d'icône dans le Dock : la coque n'a que son icône de barre de menus.
  app.dock?.hide();
  // Fermer une fenêtre ne quitte jamais : seul « Quitter » arrête le bridge.
  app.on("window-all-closed", () => {});

  const logFile = path.join(app.getPath("logs"), "open-space.log");
  const logger = new FileLogger({ file: logFile });
  const webUrl =
    process.env.OPEN_SPACE_WEB_URL?.trim() || (app.isPackaged ? PUBLISHED_WEB_URL : DEV_WEB_URL);

  const store = new ShellStore();
  // Empaquetée : le SDK ne sait pas lancer le binaire de l'archive asar, le bridge reçoit le nôtre.
  const embeddedClaude = app.isPackaged ? claudeBinary() : null;
  if (app.isPackaged && embeddedClaude === null) {
    logger.error("Binaire Claude embarqué introuvable : les agents ne pourront pas démarrer.");
  }
  // Compilation des composants React (#153) : le binaire d'esbuild de l'archive n'est pas lançable.
  const embeddedEsbuild = app.isPackaged
    ? packagedEsbuildBinaryPath(process.resourcesPath, process.platform, process.arch)
    : null;
  const bridge = new ElectronBridgeProcess({
    fork: (modulePath, args, options) => {
      const child = utilityProcess.fork(modulePath, args, { ...options, stdio: "pipe" });
      return {
        postMessage: (message) => child.postMessage(message),
        kill: () => child.kill(),
        onMessage: (listener) => void child.on("message", listener),
        onExit: (listener) => void child.on("exit", listener),
        // Erreur fatale du moteur : consignée ; l'événement « exit » qui suit pilote l'état.
        onError: (listener) =>
          void child.on("error", (type, location) => listener(`${type} (${location})`)),
        onStdout: (listener) => void child.stdout?.on("data", (c) => listener(String(c))),
        onStderr: (listener) => void child.stderr?.on("data", (c) => listener(String(c))),
      };
    },
    hostPath: paths.hostPath,
    baseEnv: process.env,
    logger,
    ...(embeddedClaude === null ? {} : { claudeExecutable: embeddedClaude }),
    ...(embeddedEsbuild === null ? {} : { esbuildExecutable: embeddedEsbuild }),
  });
  // Accord local (#156) : petite fenêtre dédiée et durcie (accord seul ou saisie masquée).
  // macOS : l'app n'a pas d'icône dans le Dock, il faut la mettre au premier plan pour la demande.
  const activate = () => {
    if (process.platform === "darwin") app.focus({ steal: true });
  };
  const consent = new ElectronConsentWindow({
    createWindow: (options) => new BrowserWindow(options),
    ipc: ipcMain,
    htmlPath: paths.consentHtmlPath,
    preloadPath: paths.consentPreloadPath,
    activate,
  });
  const supervisor = new BridgeSupervisor({
    consent,
    bridge,
    store,
    scheduler: new SystemScheduler(),
    logger,
    webUrl,
    documentsDir: documentsDirectory(),
    stopTimeoutMs: STOP_TIMEOUT_MS,
  });
  const quit = new QuitShell(supervisor, new ElectronAppQuitter(app), logger);

  // Mise à jour de l'application demandée depuis le site (#155) : le bridge s'arrête comme pour
  // « Quitter » avant l'installation. Une fois l'installation lancée, Electron quitte normalement
  // (sans le détour de `before-quit`), pour ne pas gêner l'installeur.
  let installing = false;
  const notifier = new ElectronNotifier(Notification);
  const updateApp = new UpdateApp({
    // Mises à jour automatiques (#81) : vérifiées par la coque, annoncées dans le menu, jamais
    // installées pendant qu'un agent travaille.
    store,
    notifier,
    scheduler: new SystemScheduler(),
    runningAgents: () => supervisor.runningAgents(),
    updater: createAppUpdater(logger, () => {
      installing = true;
    }),
    bridge,
    stopBridge: () => supervisor.stop(),
    restartBridge: () => supervisor.start(),
    logger,
  });
  supervisor.onUpdateRequest({
    prepare: (requestId) => void updateApp.prepare(requestId),
    install: () => void updateApp.install(),
  });
  const opener = new ElectronSystemOpener(shell, logFile);
  const openOpenSpace = new OpenOpenSpace(
    opener,
    webUrl,
    logger,
    supervisor,
    new SystemScheduler(),
  );

  const claudeLogin = new TerminalClaudeLogin({
    platform: process.platform,
    resolveBinary: claudeBinary,
    run: (command, args) =>
      new Promise<boolean>((resolve) => {
        const child = spawn(command, args, {
          detached: true,
          stdio: "ignore",
          windowsHide: false,
        });
        child.once("error", () => resolve(false));
        child.once("spawn", () => {
          child.unref();
          resolve(true);
        });
      }),
  });

  const settings = new JsonSettingsStore(path.join(app.getPath("userData"), "settings.json"));
  const actions = new MenuActions({
    updates: updateApp,
    store,
    supervisor,
    settings,
    opener,
    openOpenSpace,
    folderPicker: new ElectronFolderPicker(dialog),
    loginItems: new ElectronLoginItems(app, process.platform),
    claudeLogin,
    quit,
    documentsDir: documentsDirectory(),
    logger,
    scheduler: new SystemScheduler(),
  });

  await app.whenReady();

  // Icône « modèle » sous macOS (suit le thème clair/sombre), icône colorée ailleurs. L'icône n'est
  // créée qu'au premier rendu : une seconde instance (qui se ferme aussitôt) n'en montre aucune.
  const assets = paths.assetsDir;
  const isMac = process.platform === "darwin";
  let tray: Tray | undefined;
  const lazyTray = {
    setContextMenu: (menu: Menu) => {
      if (!tray) {
        const icon = nativeImage.createFromPath(
          path.join(assets, isMac ? "trayIconTemplate.png" : "tray-icon.png"),
        );
        if (isMac) icon.setTemplateImage(true);
        tray = new Tray(icon);
        tray.setToolTip("Open Space");
      }
      tray.setContextMenu(menu);
    },
  };

  const lifecycle = new DesktopLifecycle({
    updates: updateApp,
    about: {
      appVersion: app.getVersion(),
      bridgeVersion: BRIDGE_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      minProtocolVersion: MIN_PROTOCOL_VERSION,
    },
    singleInstance: new ElectronSingleInstance(app),
    settings,
    store,
    supervisor,
    tray: new ElectronTrayView(
      lazyTray,
      (template) => Menu.buildFromTemplate(template),
      (id) =>
        void actions.handle(id).catch((error: unknown) => {
          logger.error(`Action « ${id} » en échec :`, error);
        }),
    ),
    quitter: new ElectronAppQuitter(app),
    openOpenSpace,
    loginItems: new ElectronLoginItems(app, process.platform),
    notifier,
    scheduler: new SystemScheduler(),
    platform: process.platform,
    documentsDir: documentsDirectory(),
    logger,
  });

  // Cmd+Q, arrêt du système, Ctrl+C du terminal (dev) : toujours l'arrêt propre d'abord.
  app.on("before-quit", (event) => {
    if (installing) return;
    event.preventDefault();
    void quit.execute();
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void quit.execute());
  }

  await lifecycle.start();
}

main().catch((error: unknown) => {
  console.error("Échec du démarrage de la coque :", error);
  app.exit(1);
});
