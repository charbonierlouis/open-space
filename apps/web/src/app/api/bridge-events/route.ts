import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { relayBridgeEvent } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return relayBridgeEvent(request, getOrganisationDeps());
}
