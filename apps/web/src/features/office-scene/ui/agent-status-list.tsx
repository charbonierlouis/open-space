/** La scène 3D est masquée aux lecteurs d'écran : leur équivalent texte, « Prénom, libellé ». */
export function AgentStatusList({
  entries,
}: {
  entries: readonly { agentId: string; name: string; text: string }[];
}) {
  if (entries.length === 0) return null;
  return (
    <ul className="sr-only" aria-label="État des agents">
      {entries.map((entry) => (
        <li key={entry.agentId}>{`${entry.name}, ${entry.text}`}</li>
      ))}
    </ul>
  );
}
