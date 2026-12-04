/**
 * Relevé des faits de l'élément visé, exécuté DANS la page (`locator.evaluate`). Écrit en chaîne :
 * une fonction passée à `evaluate` est sérialisée par Playwright, et le transpileur (tsx, tsup)
 * peut y injecter des aides (`__name`) qui n'existent pas dans la page.
 *
 * L'élément est d'abord ramené à ce qu'un clic active vraiment : le lien, le bouton ou le champ
 * qui le contient ; un `<label>` vise son champ. Le NOM n'est jamais tiré de la valeur d'un champ
 * de saisie (elle peut être un secret) : seulement de ses libellés ; la valeur d'un bouton est son
 * libellé.
 */
export const ELEMENT_FACTS_SCRIPT = `(el) => {
  const interactive = "a[href], area[href], button, input, select, textarea, summary, [role=button], [role=link]";
  let target = el.closest(interactive) || el;
  // Un clic sur un label (ou sur son texte) active son contrôle : c'est lui qui est visé, sauf si
  // l'élément est lui-même un contrôle ou un lien (imbriqué dans le label).
  const label = el.closest ? el.closest("label") : null;
  if (label && label.control && target === el) target = label.control;
  // Image réactive : le clic atteint la zone (area) sous le centre de l'image.
  let area = target.tagName === "AREA" ? target : null;
  if (!area && target.tagName === "IMG" && target.useMap) {
    const map = document.querySelector('map[name="' + CSS.escape(target.useMap.replace(/^#/, "")) + '"]');
    const areas = map ? Array.from(map.querySelectorAll("area[href]")) : [];
    const box = target.getBoundingClientRect();
    const cx = box.width / 2, cy = box.height / 2;
    area = areas.find((a) => {
      const c = (a.getAttribute("coords") || "").split(",").map(Number);
      const shape = (a.getAttribute("shape") || "rect").toLowerCase();
      if (shape === "rect" && c.length >= 4) return cx >= c[0] && cx <= c[2] && cy >= c[1] && cy <= c[3];
      if (shape === "circle" && c.length >= 3) return Math.hypot(cx - c[0], cy - c[1]) <= c[2];
      return false;
    }) || areas.find((a) => (a.getAttribute("shape") || "rect").toLowerCase() === "default") || null;
  }
  const tag = target.tagName.toLowerCase();
  const formControl = tag === "input" || tag === "button" || tag === "select" || tag === "textarea";
  const type = formControl && typeof target.type === "string" ? target.type.toLowerCase() : undefined;
  const form = target.form || (target.closest ? target.closest("form") : null);
  const anchor = area || (tag === "a" ? target : target.closest ? target.closest("a[href]") : null);
  let href;
  if (anchor) {
    const raw = anchor.href;
    const text = typeof raw === "string" ? raw : raw && raw.baseVal;
    if (typeof text === "string") {
      try { href = new URL(text, document.baseURI).href; } catch (e) { href = text; }
    }
  }
  const text = (n) => (n ? (n.textContent || "").replace(/\\s+/g, " ").trim() : "");
  let role = (target.getAttribute("role") || "").split(/\\s+/)[0] || undefined;
  if (!role) {
    if (tag === "a") role = "link";
    else if (tag === "button") role = "button";
    else if (tag === "select") role = "combobox";
    else if (tag === "textarea") role = "textbox";
    else if (tag === "input") {
      if (["button", "submit", "reset", "image", "file"].includes(type)) role = "button";
      else if (type === "checkbox") role = "checkbox";
      else if (type === "radio") role = "radio";
      else if (type === "range") role = "slider";
      else if (type === "search") role = "searchbox";
      else role = "textbox";
    }
  }
  const labelledby = (target.getAttribute("aria-labelledby") || "")
    .split(/\\s+/).filter(Boolean).map((id) => text(document.getElementById(id))).join(" ").trim();
  let name = target.getAttribute("aria-label") || labelledby;
  if (!name && target.labels && target.labels.length) {
    name = Array.from(target.labels).map(text).join(" ").trim();
  }
  if (!name && tag === "input" && ["submit", "button", "reset"].includes(type)) name = target.value || "";
  if (!name && tag === "input" && type === "image") name = target.alt || "";
  if (!name && tag !== "input" && tag !== "textarea" && tag !== "select") name = text(target);
  if (!name) {
    name = target.getAttribute("title") || target.getAttribute("placeholder") ||
      target.getAttribute("alt") || target.getAttribute("name") || "";
  }
  let formAction, formMethod;
  if (form) {
    // Attributs lus tels quels : un champ nommé « action » masque la propriété form.action.
    const raw = (target.getAttribute && target.getAttribute("formaction")) || form.getAttribute("action") || "";
    try { formAction = new URL(raw, document.baseURI).href; } catch (e) { formAction = raw; }
    formMethod = ((target.getAttribute && target.getAttribute("formmethod")) || form.getAttribute("method") || "get").toLowerCase();
  }
  return {
    tag,
    type,
    autocomplete: target.getAttribute("autocomplete") || undefined,
    inForm: !!form,
    download: !!anchor && anchor.hasAttribute("download"),
    href,
    role,
    name: name ? name.slice(0, 200) : undefined,
    htmlName: target.getAttribute("name") || undefined,
    id: target.getAttribute("id") || undefined,
    placeholder: target.getAttribute("placeholder") || undefined,
    formAction,
    formMethod,
  };
}`;
