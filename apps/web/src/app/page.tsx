import { DEFAULT_BRIDGE_PORT, PROTOCOL_VERSION } from "@open-space/shared";
import { BridgeStatusPanel } from "@/features/bridge-connection/ui/bridge-status-panel";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
      <BridgeStatusPanel />
      <h1 className="text-4xl font-semibold tracking-tight">Open Space</h1>
      <p className="max-w-md text-lg text-zinc-600 dark:text-zinc-400">
        Gérez vos agents Claude Code comme une entreprise, dans un open space en 3D.
      </p>
      <p className="font-mono text-sm text-zinc-500">
        Bridge attendu sur ws://127.0.0.1:{DEFAULT_BRIDGE_PORT} · protocole v{PROTOCOL_VERSION}
      </p>
    </main>
  );
}
