import type { AgentActivity } from "@open-space/shared/domain";
import { summarizeToolInput } from "./tool-target";

const READ_TOOLS = new Set(["Read", "Grep", "Glob", "LS"]);
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** Activité d'animation et détail lisible pour un appel d'outil. */
export function describeToolUse(
  tool: string,
  input: unknown,
): { activity: AgentActivity; detail: string } {
  const target = summarizeToolInput(input);
  const withTarget = (verb: string) => (target ? `${verb} ${target}` : verb);
  if (READ_TOOLS.has(tool)) {
    const verb = tool === "Read" ? "Lit" : tool === "LS" ? "Liste" : "Cherche";
    return { activity: "reading", detail: withTarget(verb) };
  }
  if (EDIT_TOOLS.has(tool)) return { activity: "editing", detail: withTarget("Édite") };
  if (tool === "Bash") return { activity: "running_command", detail: withTarget("Exécute :") };
  return { activity: "thinking", detail: withTarget(`Utilise ${tool}`) };
}
