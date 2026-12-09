/** Événement du menu mobile, réduit à ce qui décide de sa fermeture (règle pure). */
export type MenuEvent =
  | { readonly type: "keydown"; readonly key: string }
  | { readonly type: "click"; readonly targetTag: string };

/** Le menu se referme à Échap et au clic sur un lien (la page défile vers l'ancre). */
export function shouldCloseMenu(event: MenuEvent): boolean {
  return event.type === "keydown" ? event.key === "Escape" : event.targetTag === "A";
}
