/** « 10 h 05 » : heure locale, minutes sur deux chiffres. */
export function clockLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
}
