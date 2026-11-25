import { DEFAULT_BRIDGE_PORT, PROTOCOL_VERSION } from "@open-space/shared";
import { BridgeStatusPanel } from "@/features/bridge-connection/ui/bridge-status-panel";
import { OrganisationPanel } from "@/features/organisation/ui/organisation-panel";
import { OrganisationProvider } from "@/features/organisation/ui/organisation-provider";
import { OfficeSceneBackdrop } from "@/features/office-scene/ui/office-scene-backdrop";

export default function Home() {
  return (
    <OrganisationProvider>
      <OfficeSceneBackdrop />
      {/* Le contenu passe au-dessus de la scène sans la bloquer : seuls ses blocs captent la souris. */}
      <main className="pointer-events-none relative z-10 flex flex-1 flex-col gap-6 p-4 text-left sm:p-6">
        <div className="pointer-events-auto contents">
          <BridgeStatusPanel />
        </div>
        <div className="pointer-events-auto contents">
          <OrganisationPanel />
        </div>
        <div className="pointer-events-auto max-w-md rounded-xl border border-zinc-200 bg-white/90 p-5 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
          <h1 className="text-3xl font-semibold tracking-tight">Open Space</h1>
          <p className="mt-2 text-base text-zinc-700 dark:text-zinc-300">
            Gérez vos agents Claude Code comme une entreprise, dans un open space en 3D.
          </p>
          <p className="mt-3 font-mono text-sm text-zinc-600 dark:text-zinc-400">
            Bridge attendu sur ws://127.0.0.1:{DEFAULT_BRIDGE_PORT} · protocole v{PROTOCOL_VERSION}
          </p>
        </div>
      </main>
    </OrganisationProvider>
  );
}
