import { BridgeConnectionProvider } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { OrganisationProvider } from "@/features/organisation/ui/organisation-provider";
import { LiveWorkProvider } from "./live-work-provider";
import { AppShell } from "./shell/app-shell";

/** Page statique : la scène plein écran et la coque (en-tête, actions, fenêtres) se montent côté client. */
export default function Home() {
  return (
    <OrganisationProvider>
      <BridgeConnectionProvider>
        <LiveWorkProvider>
          <main className="relative flex-1">
            <AppShell />
          </main>
        </LiveWorkProvider>
      </BridgeConnectionProvider>
    </OrganisationProvider>
  );
}
