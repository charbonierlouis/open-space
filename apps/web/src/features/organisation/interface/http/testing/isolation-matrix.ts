/**
 * Matrice d'isolation (#76, #123) : chaque route de `src/app/api` et le handler qui la sert. Le
 * test d'isolation (`isolation.test.ts`) exécute un test par ligne (401 sans session, 404 pour les
 * données d'une autre entreprise) ; le garde-fou (`route-guard.test.ts`) exige qu'aucune route ne
 * soit absente de cette liste. Ajouter une route = ajouter sa ligne ET son test.
 */
export interface IsolationMatrixEntry {
  /** `MÉTHODE /chemin`, segments dynamiques notés `:id`. */
  readonly route: string;
  /** Nom du handler exporté par `handlers.ts` que la route appelle. */
  readonly handler: string;
}

export const ISOLATION_MATRIX: readonly IsolationMatrixEntry[] = [
  { route: "GET /api/offices", handler: "listOffices" },
  { route: "GET /api/offices/free-slots", handler: "listFreeSlots" },
  { route: "POST /api/offices", handler: "createOffice" },
  { route: "GET /api/offices/:id", handler: "getOffice" },
  { route: "PATCH /api/offices/:id", handler: "updateOffice" },
  { route: "DELETE /api/offices/:id", handler: "deleteOffice" },
  { route: "GET /api/catalogue", handler: "listCatalogue" },
  { route: "POST /api/catalogue", handler: "createCustomProfile" },
  { route: "GET /api/agents", handler: "listAgents" },
  { route: "POST /api/agents", handler: "createAgent" },
  { route: "GET /api/agents/:id", handler: "getAgent" },
  { route: "PATCH /api/agents/:id", handler: "updateAgent" },
  { route: "DELETE /api/agents/:id", handler: "deleteAgent" },
  { route: "POST /api/agents/:id/restriction", handler: "restrictAgent" },
  { route: "PUT /api/agents/:id/permissions", handler: "setAgentPermissions" },
  { route: "GET /api/tasks", handler: "listTasks" },
  { route: "POST /api/tasks", handler: "createTask" },
  { route: "GET /api/tasks/:id", handler: "getTask" },
  { route: "PATCH /api/tasks/:id", handler: "updateTask" },
  { route: "DELETE /api/tasks/:id", handler: "deleteTask" },
  { route: "POST /api/tasks/:id/transitions", handler: "transitionTask" },
  { route: "POST /api/tasks/:id/ceo-assignment", handler: "assignTaskFromCeo" },
  { route: "POST /api/tasks/:id/workflow", handler: "startWorkflowRun" },
  { route: "GET /api/tasks/:id/workflow", handler: "getWorkflowRun" },
  { route: "POST /api/tasks/:id/workflow/retry", handler: "retryWorkflowRun" },
  { route: "POST /api/tasks/:id/workflow/stop", handler: "stopWorkflowRun" },
  { route: "GET /api/ceo/team", handler: "getCeoTeam" },
  { route: "POST /api/tasks/dispatch", handler: "dispatchTasks" },
  { route: "POST /api/tasks/reconcile", handler: "reconcileTasks" },
  { route: "GET /api/activity", handler: "listActivity" },
  { route: "GET /api/deliverables", handler: "listDeliverables" },
  { route: "POST /api/bridge-events", handler: "relayBridgeEvent" },
  { route: "GET /api/workflows", handler: "listWorkflows" },
  { route: "POST /api/workflows", handler: "createWorkflow" },
  { route: "GET /api/workflows/:id", handler: "getWorkflow" },
  { route: "PATCH /api/workflows/:id", handler: "updateWorkflow" },
  { route: "DELETE /api/workflows/:id", handler: "deleteWorkflow" },
  { route: "POST /api/workflows/:id/duplicate", handler: "duplicateWorkflow" },
  { route: "GET /api/routines", handler: "listRoutines" },
  { route: "POST /api/routines", handler: "createRoutine" },
  { route: "GET /api/routines/:id", handler: "getRoutine" },
  { route: "PATCH /api/routines/:id", handler: "updateRoutine" },
  { route: "DELETE /api/routines/:id", handler: "deleteRoutine" },
  { route: "POST /api/routines/:id/run", handler: "runRoutine" },
  { route: "GET /api/routines/:id/history", handler: "getRoutineHistory" },
  { route: "GET /api/conversation", handler: "getConversation" },
  { route: "GET /api/conversation/context", handler: "getConversationContext" },
  { route: "POST /api/conversation/new", handler: "startNewConversation" },
  { route: "POST /api/conversation/read", handler: "markConversationRead" },
  { route: "POST /api/conversation/messages", handler: "sendConversationMessage" },
  { route: "POST /api/conversation/ceo-replies", handler: "recordCeoReply" },
  { route: "POST /api/conversation/messages/:id/accept", handler: "acceptTaskProposal" },
  { route: "POST /api/conversation/messages/:id/decline", handler: "declineTaskProposal" },
  { route: "GET /api/company/tools", handler: "listCompanyTools" },
  { route: "POST /api/company/tools", handler: "addCompanyTool" },
  { route: "DELETE /api/company/tools/:id", handler: "removeCompanyTool" },
  { route: "PUT /api/offices/:id/tools", handler: "setOfficeToolAccess" },
  { route: "PUT /api/agents/:id/tools", handler: "setAgentToolAccess" },
  { route: "GET /api/agents/:id/tools/effective", handler: "getEffectiveTools" },
  { route: "GET /api/connector-registry", handler: "searchConnectorRegistry" },
  { route: "GET /api/company", handler: "getCompany" },
  { route: "PATCH /api/company", handler: "updateCompany" },
  { route: "GET /api/company-templates", handler: "listCompanyTemplates" },
  { route: "POST /api/company/template", handler: "applyCompanyTemplate" },
];
