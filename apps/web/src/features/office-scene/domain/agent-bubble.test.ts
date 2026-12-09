import { describe, expect, it } from "vitest";
import type { AgentActivity } from "@open-space/shared/domain";
import {
  BUBBLE_MAX_CHARS,
  activityBubble,
  agentBubbles,
  bubbleLabel,
  bubbleMode,
  shortenMiddle,
  type AgentLiveState,
} from "./agent-bubble";
import { placeCharacters } from "./characters";
import { computeFloorPlan } from "./floor-plan";
import { SCREEN_SHARE_HEAD_CLEARANCE, SCREEN_SHARE_LABEL } from "./screen-share";

describe("shortenMiddle : coupe au milieu pour garder la fin (le nom du fichier)", () => {
  it("laisse intact un texte assez court", () => {
    expect(shortenMiddle("Lit README.md", 30)).toBe("Lit README.md");
  });

  it("garde le début et la fin, au plus `max` caractères, avec une ellipse", () => {
    const text = "Édite src/features/office-scene/ui/character-primitives.ts";
    const short = shortenMiddle(text, 30);
    expect([...short]).toHaveLength(30);
    expect(short).toContain("…");
    expect(short.startsWith("Édite")).toBe(true);
    expect(short.endsWith("primitives.ts")).toBe(true);
  });

  it("ne coupe jamais un caractère composé (emoji)", () => {
    const short = shortenMiddle("😀".repeat(50), 10);
    expect([...short]).toHaveLength(10);
    expect(short).not.toMatch(/�/);
    expect(short.replaceAll("😀", "").replace("…", "")).toBe("");
  });
});

describe("activityBubble : picto, phrase et ton de chaque activité", () => {
  it("n'a pas de bulle au repos", () => {
    expect(activityBubble("idle")).toBeNull();
  });

  it("reprend l'action courante du détail reçu (« Édite src/app.ts »)", () => {
    expect(activityBubble("editing", "Édite src/app.ts")).toMatchObject({
      text: "Édite src/app.ts",
    });
    expect(activityBubble("reading", "Lit README.md")).toMatchObject({ text: "Lit README.md" });
  });

  it("replie sur une phrase générique sans détail", () => {
    expect(activityBubble("editing")?.text).toBe("Édite un fichier");
    expect(activityBubble("reading")?.text).toBe("Consulte des fichiers");
    expect(activityBubble("thinking")?.text).toBe("Réfléchit…");
    expect(activityBubble("waiting_permission")?.text).toBe("Attend votre accord");
    expect(activityBubble("done")?.text).toBe("Terminé");
    expect(activityBubble("error")?.text).toBe("Rencontre une erreur");
  });

  it("n'affiche jamais la commande : une commande peut contenir un secret", () => {
    const bubble = activityBubble(
      "running_command",
      "Exécute : curl -H 'Authorization: Bearer sk-secret' https://x",
    );
    expect(bubble?.text).toBe("Lance une commande");
    expect(bubbleLabel(bubble!)).not.toContain("secret");
  });

  it("n'affiche pas non plus le détail d'une réflexion ou d'une attente (texte libre)", () => {
    expect(activityBubble("thinking", "Utilise mcp__secret_tool")?.text).toBe("Réfléchit…");
    expect(activityBubble("waiting_permission", "Exécuter : rm -rf /")?.text).toBe(
      "Attend votre accord",
    );
  });

  it("épure le détail : retours à la ligne et caractères de contrôle écartés, espaces réduits", () => {
    const bubble = activityBubble("editing", "Édite   src/a.ts\n\u0007‮  ./b.ts");
    expect(bubble?.text).toBe("Édite src/a.ts ./b.ts");
  });

  it("coupe le détail trop long à la limite de la bulle", () => {
    const bubble = activityBubble("editing", `Édite ${"dossier/".repeat(40)}fichier.ts`);
    expect([...bubble!.text].length).toBeLessThanOrEqual(BUBBLE_MAX_CHARS);
    expect(bubble!.text.endsWith("fichier.ts")).toBe(true);
  });

  it("un détail vide ou blanc retombe sur la phrase générique", () => {
    expect(activityBubble("editing", "  \n ")?.text).toBe("Édite un fichier");
  });

  it("chaque activité a son picto, tous différents, en tête du libellé", () => {
    const activities: AgentActivity[] = [
      "thinking",
      "reading",
      "editing",
      "running_command",
      "waiting_permission",
      "done",
      "error",
    ];
    const bubbles = activities.map((activity) => activityBubble(activity)!);
    expect(new Set(bubbles.map((b) => b.icon)).size).toBe(activities.length);
    for (const bubble of bubbles) expect(bubbleLabel(bubble)).toBe(`${bubble.icon} ${bubble.text}`);
  });

  it("le ton signale ce qui demande l'attention de l'utilisateur", () => {
    expect(activityBubble("waiting_permission")?.tone).toBe("attention");
    expect(activityBubble("error")?.tone).toBe("error");
    expect(activityBubble("done")?.tone).toBe("success");
    expect(activityBubble("editing")?.tone).toBe("neutral");
  });
});

const room = (
  id: string,
  occupants: { id: string; color: string; sharingScreen?: boolean; ceo?: true }[],
) => ({
  id,
  name: id,
  seats: 4,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood" as const,
  occupants,
});

describe("agentBubbles : une seule bulle lisible par agent (priorité)", () => {
  const plan = computeFloorPlan([
    room("o1", [
      { id: "a1", color: "#111111" },
      { id: "a2", color: "#222222", sharingScreen: true },
      { id: "a3", color: "#333333", sharingScreen: true },
      { id: "a4", color: "#444444" },
    ]),
  ]);
  const live: Record<string, AgentLiveState> = {
    a1: { activity: "editing", detail: "Édite src/app.ts" },
    a2: { activity: "running_command", detail: "Exécute : ls" },
    a3: { activity: "waiting_permission" },
  };
  const bubbles = agentBubbles(plan, live);
  const of = (id: string) => bubbles.filter((b) => b.agentId === id);

  it("jamais deux bulles pour un même agent", () => {
    const owners = bubbles.map((b) => b.agentId);
    expect(new Set(owners).size).toBe(owners.length);
  });

  it("un agent au travail a une bulle d'activité, posée au-dessus de sa tête", () => {
    const [bubble] = of("a1");
    expect(bubble).toMatchObject({
      kind: "activity",
      officeId: "o1",
      label: "⌨️ Édite src/app.ts",
    });
    const character = placeCharacters(plan.rooms[0]!.workstations)[0]!;
    expect(bubble!.position).toEqual({ x: character.pivot.x, z: character.pivot.z });
    expect(bubble!.elevation).toBeCloseTo(character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE);
  });

  it("l'indicateur d'écran partagé l'emporte sur la bulle d'activité ordinaire", () => {
    expect(of("a2")).toHaveLength(1);
    expect(of("a2")[0]).toMatchObject({ kind: "screen-share", label: SCREEN_SHARE_LABEL });
  });

  it("…sauf une demande d'accord : elle réclame l'utilisateur, la bulle d'activité reprend la main", () => {
    expect(of("a3")).toHaveLength(1);
    expect(of("a3")[0]).toMatchObject({ kind: "activity", tone: "attention" });
  });

  it("un agent sans activité n'a pas de bulle, ni un agent au repos", () => {
    expect(of("a4")).toEqual([]);
    expect(
      agentBubbles(plan, { a1: { activity: "idle" } }).filter((b) => b.agentId === "a1"),
    ).toEqual([]);
  });

  it("un agent qui partage son écran au repos garde son indicateur", () => {
    const sharing = agentBubbles(plan, { a2: { activity: "idle" } });
    expect(sharing.map((b) => [b.agentId, b.kind])).toEqual([
      ["a2", "screen-share"],
      ["a3", "screen-share"],
    ]);
  });

  it("le CEO a sa propre bulle (sa scène) : jamais de bulle d'activité en plus", () => {
    const withCeo = computeFloorPlan([
      {
        ...room("ceo", [{ id: "boss", color: "#111111", ceo: true }]),
        kind: "ceo",
      },
    ]);
    expect(agentBubbles(withCeo, { boss: { activity: "editing" } })).toEqual([]);
  });

  it("ignore les agents qui ne sont pas dans la scène", () => {
    const quiet = computeFloorPlan([room("o1", [{ id: "a1", color: "#111111" }])]);
    expect(agentBubbles(quiet, { inconnu: { activity: "editing" } })).toEqual([]);
  });
});

describe("bubbleMode : quand la bulle est lisible en entier", () => {
  const bubble = (kind: "activity" | "screen-share" = "activity") =>
    agentBubbles(
      computeFloorPlan([
        room("o1", [{ id: "a1", color: "#111111", sharingScreen: kind === "screen-share" }]),
      ]),
      { a1: { activity: "editing", detail: "Édite src/app.ts" } },
    )[0]!;

  it("vue d'ensemble : seul le picto, pour ne pas surcharger l'étage", () => {
    expect(bubbleMode(bubble(), { focused: false, zoom: 20 })).toBe("icon");
  });

  it("vue d'ensemble très réduite (petit écran) : les pictos sans enjeu sont masqués, pas empilés", () => {
    expect(bubbleMode(bubble(), { focused: false, zoom: 6 })).toBe("hidden");
  });

  it("…mais une demande d'accord ou une erreur reste toujours visible, en picto", () => {
    const plan = computeFloorPlan([room("o1", [{ id: "a1", color: "#111111" }])]);
    for (const activity of ["waiting_permission", "error"] as const) {
      const urgent = agentBubbles(plan, { a1: { activity } })[0]!;
      expect(bubbleMode(urgent, { focused: false, zoom: 6 }), activity).toBe("icon");
    }
  });

  it("pièce ciblée : le texte complet, quel que soit le zoom", () => {
    expect(bubbleMode(bubble(), { focused: true, zoom: 12 })).toBe("full");
  });

  it("zoom rapproché : le texte complet", () => {
    expect(bubbleMode(bubble(), { focused: false, zoom: 400 })).toBe("full");
  });

  it("l'attente d'accord suit la même règle que les autres activités", () => {
    const needs = agentBubbles(computeFloorPlan([room("o1", [{ id: "a1", color: "#111111" }])]), {
      a1: { activity: "waiting_permission" },
    })[0]!;
    expect(bubbleMode(needs, { focused: false, zoom: 20 })).toBe("icon");
    expect(bubbleMode(needs, { focused: true, zoom: 12 })).toBe("full");
  });

  it("l'indicateur d'écran partagé (#121) garde son texte complet en toute circonstance", () => {
    expect(bubbleMode(bubble("screen-share"), { focused: false, zoom: 12 })).toBe("full");
  });
});
