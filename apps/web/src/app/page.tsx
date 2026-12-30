import { BridgeConnectionProvider } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { ClaudeConnectionProvider } from "@/features/bridge-connection/ui/claude-connection-provider";
import { OrganisationProvider } from "@/features/organisation/ui/organisation-provider";
import { AmbianceHost } from "./ambiance-host";
import { AgentActionsHost } from "./agent-actions-host";
import { AgentChatProvider } from "./agent-chat-provider";
import { CeoChatProvider } from "./ceo-chat-provider";
import { ClaudeLoginAccessHost } from "./claude-login-access-host";
import { LiveWorkProvider } from "./live-work-provider";
import { MyDayProvider } from "./my-day-provider";
import { CompanySession } from "./auth/company-session";
import { WorkflowRunsHost } from "./workflow-runs-host";
import { AppShell } from "./shell/app-shell";

/**
 * La scène plein écran et la coque (en-tête, actions, fenêtres) se montent côté client, une fois
 * l'entreprise de la session retrouvée (`CompanySession`, premier appel de l'API).
 */
export default function Home() {
  return (
    <div className="theme-nuit flex flex-1 flex-col">
      <CompanySession>
        <OrganisationProvider>
          <BridgeConnectionProvider>
            <ClaudeConnectionProvider>
              <ClaudeLoginAccessHost>
                <LiveWorkProvider>
                  <AgentActionsHost>
                    <CeoChatProvider>
                      <AgentChatProvider>
                        <MyDayProvider>
                          <WorkflowRunsHost>
                            <main className="relative flex-1">
                              <AmbianceHost>
                                <AppShell />
                              </AmbianceHost>
                            </main>
                          </WorkflowRunsHost>
                        </MyDayProvider>
                      </AgentChatProvider>
                    </CeoChatProvider>
                  </AgentActionsHost>
                </LiveWorkProvider>
              </ClaudeLoginAccessHost>
            </ClaudeConnectionProvider>
          </BridgeConnectionProvider>
        </OrganisationProvider>
      </CompanySession>
    </div>
  );
}
