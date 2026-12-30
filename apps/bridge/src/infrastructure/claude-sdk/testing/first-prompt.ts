import type { SessionPrompt } from "../claude-agent-session-launcher";

/** Consigne donnée au moteur : texte seul, ou premier message de l'entrée en flux (#420). */
export async function firstPrompt(prompt: SessionPrompt): Promise<unknown> {
  if (typeof prompt === "string") return prompt;
  for await (const message of prompt) return message.message.content;
  return undefined;
}
