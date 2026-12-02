import { BridgeConnectionProvider } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { CompanyProvider } from "@/features/organisation/ui/company-provider";
import { OrganisationProvider } from "@/features/organisation/ui/organisation-provider";
import { LiveWorkProvider } from "./live-work-provider";
import { AppShell } from "./shell/app-shell";

/**
 * La scène plein écran et la coque (en-tête, actions, fenêtres) se montent côté client, une fois
 * l'entreprise de la session retrouvée (`CompanyProvider`, premier appel de l'API).
 */
export default function Home() {
  return (
    <CompanyProvider>
      <OrganisationProvider>
        <BridgeConnectionProvider>
          <LiveWorkProvider>
            <main className="relative flex-1">
              <AppShell />
            </main>
          </LiveWorkProvider>
        </BridgeConnectionProvider>
      </OrganisationProvider>
    </CompanyProvider>
  );
}
