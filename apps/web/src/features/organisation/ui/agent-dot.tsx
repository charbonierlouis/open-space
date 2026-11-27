/** Pastille d'un agent (initiale sur fond pastel, cerclée de sa couleur) : décorative, le nom est écrit à côté. */
export function AgentDot({
  initial,
  color,
  background,
  size = "md",
}: {
  initial: string;
  color: string;
  background: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden="true"
      style={{ background, boxShadow: `inset 0 0 0 2px ${color}` }}
      className={`flex shrink-0 items-center justify-center rounded-full font-bold text-[#1C1B22] ${size === "sm" ? "size-6 text-xs" : "size-8 text-sm"}`}
    >
      {initial}
    </span>
  );
}
