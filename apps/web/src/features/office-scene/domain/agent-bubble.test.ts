import { describe, expect, it } from "vitest";
import type { AgentActivity } from "@open-space/shared/domain";
import {
  BUBBLE_MAX_CHARS,
  PASTILLE_RANK,
  activityBubble,
  agentBubbles,
  bubbleMode,
  groupBubblesByRoom,
  pastilleContent,
  resolveOverlaps,
  shortenMiddle,
  type AgentLiveState,
  type PastilleState,
} from "./agent-bubble";
import { placeCharacters } from "./characters";
import { computeFloorPlan } from "./floor-plan";
import { SCREEN_SHARE_HEAD_CLEARANCE } from "./screen-share";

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
    expect(bubble?.text).not.toContain("secret");
  });

  it("n'affiche pas non plus le détail d'une réflexion ou d'une attente (texte libre)", () => {
    expect(activityBubble("thinking", "Utilise mcp__secret_tool")?.text).toBe("Réfléchit…");
    expect(activityBubble("waiting_permission", "Exécuter : rm -rf /")?.text).toBe(
      "Attend votre accord",
    );
  });

  it("épure le détail : retours à la ligne et caractères de contrôle écartés, espaces réduits", () => {
    const bubble = activityBubble("editing", "Édite   a.ts\n\u0007\u202e  b.ts");
    expect(bubble?.text).toBe("Édite a.ts b.ts");
  });

  it("coupe le détail trop long à la limite de la bulle", () => {
    const bubble = activityBubble("editing", `Édite ${"dossier/".repeat(40)}fichier.ts`);
    expect([...bubble!.text].length).toBeLessThanOrEqual(BUBBLE_MAX_CHARS);
    expect(bubble!.text.endsWith("fichier.ts")).toBe(true);
  });

  it("un détail vide ou blanc retombe sur la phrase générique", () => {
    expect(activityBubble("editing", "  \n ")?.text).toBe("Édite un fichier");
  });

  it("chaque activité désigne son état de pastille", () => {
    const states: [AgentActivity, PastilleState][] = [
      ["thinking", "thinking"],
      ["reading", "reading"],
      ["editing", "editing"],
      ["running_command", "command"],
      ["waiting_permission", "permission"],
      ["done", "done"],
      ["error", "error"],
    ];
    for (const [activity, state] of states) expect(activityBubble(activity)?.state).toBe(state);
  });
});

/** Tous les états vrais à la fois : chaque cas en retire pour vérifier le suivant. */
const EVERYTHING = {
  offline: true,
  live: { activity: "error" },
  flags: { paused: true, working: true, toReview: true },
  sharing: true,
  ceoStage: "delegating",
} as const;

describe("pastilleContent : une seule pastille, le plus petit rang l'emporte (Figma 54:630)", () => {
  const shown = (input: Parameters<typeof pastilleContent>[0]) => {
    const { state, text } = pastilleContent(input);
    return [state, text];
  };
  const base = { offline: false, sharing: false } as const;

  it("ordinateur déconnecté : remplace tout", () => {
    expect(shown(EVERYTHING)).toEqual(["offline", "Ordinateur déconnecté"]);
  });

  it("erreur, puis accord, puis pause, puis écran partagé, puis terminé", () => {
    const on = { ...EVERYTHING, offline: false };
    expect(shown(on)).toEqual(["error", "Rencontre une erreur"]);
    expect(shown({ ...on, live: { activity: "waiting_permission" } })).toEqual([
      "permission",
      "Attend votre accord",
    ]);
    expect(shown({ ...on, live: { activity: "done" } })).toEqual([
      "paused",
      "En pause · limite atteinte",
    ]);
    expect(shown({ ...on, live: { activity: "done" }, flags: {} })).toEqual([
      "screen_share",
      "Partage son écran · Voir",
    ]);
    expect(shown({ ...base, live: { activity: "done" }, ceoStage: "delegating" })).toEqual([
      "done",
      "Terminé",
    ]);
  });

  it("une question (#261) : après une demande d'accord, avant la pause et le travail", () => {
    const flags = { question: true, paused: true, working: true, toReview: true } as const;
    expect(shown({ ...base, flags })).toEqual(["question", "Vous pose une question"]);
    expect(shown({ ...base, flags, live: { activity: "editing" } })[0]).toBe("question");
    expect(shown({ ...base, flags, live: { activity: "waiting_permission" } })[0]).toBe(
      "permission",
    );
  });

  it("tâche confiée (CEO) avant sa réflexion et son action", () => {
    expect(shown({ ...base, ceoStage: "delegating", live: { activity: "editing" } })).toEqual([
      "task_assigned",
      "Tâche confiée !",
    ]);
    expect(shown({ ...base, ceoStage: "thinking" })).toEqual(["thinking", "Réfléchit…"]);
  });

  it("l'action précise avant « Travaille », lui-même avant « Travail à relire »", () => {
    const flags = { working: true, toReview: true } as const;
    expect(shown({ ...base, flags, live: { activity: "reading" } })[0]).toBe("reading");
    expect(shown({ ...base, flags, live: { activity: "idle" } })).toEqual(["working", "Travaille"]);
    expect(shown({ ...base, flags })).toEqual(["working", "Travaille"]);
    expect(shown({ ...base, flags: { toReview: true } })).toEqual([
      "to_review",
      "Travail à relire",
    ]);
  });

  it("rien à faire : « Disponible »", () => {
    expect(shown(base)).toEqual(["idle", "Disponible"]);
  });

  it("les rangs suivent le tableau Figma", () => {
    expect(PASTILLE_RANK).toEqual({
      offline: 1,
      error: 2,
      permission: 3,
      question: 4,
      paused: 5,
      screen_share: 6,
      done: 7,
      task_assigned: 8,
      thinking: 9,
      reading: 9,
      editing: 9,
      command: 9,
      working: 10,
      replying: 11,
      to_review: 12,
      idle: 13,
    });
  });
});

const room = (
  id: string,
  occupants: { id: string; name?: string; color: string; sharingScreen?: boolean; ceo?: true }[],
) => ({
  id,
  name: id,
  seats: 4,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood" as const,
  occupants,
});

const agent = (id: string, name = id) => ({ id, name, color: "#111111" });

describe("agentBubbles : une pastille par agent", () => {
  const plan = computeFloorPlan([room("o1", [agent("a1", "Lina"), agent("a2", "Sam")])]);

  it("nomme l'agent et se pose au-dessus de sa tête", () => {
    const [bubble, other] = agentBubbles(plan, {
      a1: { activity: "editing", detail: "Édite src/app.ts" },
    });
    expect(bubble).toMatchObject({
      agentId: "a1",
      officeId: "o1",
      name: "Lina",
      state: "editing",
      text: "Édite src/app.ts",
    });
    expect(other).toMatchObject({ name: "Sam", state: "idle" });
    const character = placeCharacters(plan.rooms[0]!.workstations)[0]!;
    expect(bubble!.position).toEqual({ x: character.pivot.x, z: character.pivot.z });
    expect(bubble!.elevation).toBeCloseTo(character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE);
  });

  it("applique les drapeaux de tâche, l'écran partagé et la coupure", () => {
    const sharing = computeFloorPlan([
      room("o1", [agent("a1"), { ...agent("a2"), sharingScreen: true }]),
    ]);
    const states = (offline: boolean) =>
      agentBubbles(sharing, {}, { offline, flags: { a1: { toReview: true } } }).map((b) => b.state);
    expect(states(false)).toEqual(["to_review", "screen_share"]);
    expect(states(true)).toEqual(["offline", "offline"]);
  });

  it("le CEO a la même pastille, nourrie par sa scène", () => {
    const withCeo = computeFloorPlan([
      { ...room("ceo", [{ ...agent("boss", "CEO"), ceo: true as const }]), kind: "ceo" as const },
    ]);
    expect(agentBubbles(withCeo, {}, { ceoStage: "delegating" })).toMatchObject([
      { agentId: "boss", state: "task_assigned" },
    ]);
  });

  it("ignore les agents qui ne sont pas dans la scène", () => {
    expect(agentBubbles(plan, { inconnu: { activity: "editing" } }).map((b) => b.state)).toEqual([
      "idle",
      "idle",
    ]);
  });
});

const only = (live?: AgentLiveState) =>
  agentBubbles(computeFloorPlan([room("o1", [agent("a1", "Lina")])]), live ? { a1: live } : {})[0]!;

describe("bubbleMode : Complet, Picto, badge de pièce", () => {
  const editing = only({ activity: "editing" });

  it("pièce ciblée ou zoom proche : Complet, y compris « Disponible »", () => {
    expect(bubbleMode(editing, { focused: true, zoom: 12 })).toBe("full");
    expect(bubbleMode(editing, { focused: false, zoom: 400 })).toBe("full");
    expect(bubbleMode(only(), { focused: true, zoom: 12 })).toBe("full");
  });

  it("vue d'ensemble : Picto ; le partage d'écran aussi (il reste cliquable)", () => {
    expect(bubbleMode(editing, { focused: false, zoom: 20 })).toBe("icon");
    const sharing = { ...editing, state: "screen_share" as const };
    expect(bubbleMode(sharing, { focused: false, zoom: 20 })).toBe("icon");
  });

  it("tous les agents changent de format au même zoom : un état urgent n'est jamais réduit avant un autre", () => {
    const short = only({ activity: "done" });
    const long = only({ activity: "waiting_permission" });
    for (let zoom = 4; zoom <= 400; zoom += 4) {
      const view = { focused: false, zoom };
      expect(bubbleMode(long, view), `zoom ${zoom}`).toBe(bubbleMode(short, view));
    }
  });

  it("petit écran : regroupé par pièce", () => {
    expect(bubbleMode(editing, { focused: false, zoom: 6 })).toBe("grouped");
  });

  it("vue d'ensemble : pas de picto « Disponible »", () => {
    expect(bubbleMode(only(), { focused: false, zoom: 20 })).toBe("hidden");
    expect(bubbleMode(only(), { focused: false, zoom: 6 })).toBe("hidden");
  });
});

describe("resolveOverlaps : la plus prioritaire reste en Complet, l'autre passe en Picto", () => {
  const at = (id: string, state: PastilleState, x: number, z = 0) => ({
    bubble: { ...only({ activity: "editing" }), agentId: id, state, position: { x, z } },
    mode: "full" as const,
  });
  const view = { zoom: 40, azimuth: Math.PI / 4 };
  const modes = (items: ReturnType<typeof at>[]) =>
    resolveOverlaps(items, view).map((i) => [i.bubble.agentId, i.mode]);

  it("deux pastilles au même endroit : la moins prioritaire se réduit", () => {
    expect(modes([at("a", "editing", 0), at("b", "error", 0.1)])).toEqual([
      ["a", "icon"],
      ["b", "full"],
    ]);
  });

  it("un Picto réduit garde sa place : une pastille moins prioritaire ne le recouvre pas", () => {
    const items = [at("a", "error", 0), at("b", "permission", 2.5), at("c", "idle", 4.5)];
    expect(resolveOverlaps(items, { zoom: 40, azimuth: 0 }).map((i) => i.mode)).toEqual([
      "full",
      "icon",
      "icon",
    ]);
  });

  it("un Picto d'une autre pièce n'est pas recouvert par un Complet moins prioritaire", () => {
    const items = [{ ...at("a", "permission", 0), mode: "icon" as const }, at("b", "idle", 0.5)];
    expect(resolveOverlaps(items, view).map((i) => i.mode)).toEqual(["icon", "icon"]);
  });

  it("éloignées : les deux restent en Complet", () => {
    expect(modes([at("a", "editing", 0), at("b", "error", 20, -20)])).toEqual([
      ["a", "full"],
      ["b", "full"],
    ]);
  });
});

describe("groupBubblesByRoom : un seul badge par pièce quand tout est trop petit", () => {
  const plan = computeFloorPlan([
    room("o1", [agent("a1"), agent("a2"), agent("a3")]),
    { ...room("o2", [agent("b1")]), slot: { x: 1, y: 0 } },
  ]);
  const busy = (live: Record<string, AgentLiveState>) =>
    agentBubbles(plan, live).filter((b) => b.state !== "idle");

  it("compte les agents concernés et montre l'état le plus prioritaire", () => {
    const badges = groupBubblesByRoom(
      busy({
        a1: { activity: "editing" },
        a2: { activity: "waiting_permission" },
        a3: { activity: "error" },
        b1: { activity: "thinking" },
      }),
    );
    expect(badges.map((b) => [b.officeId, b.count, b.state])).toEqual([
      ["o1", 3, "error"],
      ["o2", 1, "thinking"],
    ]);
  });

  it("aucune pastille, aucun badge", () => {
    expect(groupBubblesByRoom([])).toEqual([]);
  });
});

describe("beaucoup d'agents", () => {
  const plan = computeFloorPlan(
    Array.from({ length: 30 }, (_, r) => ({
      ...room(
        `o${r}`,
        Array.from({ length: 4 }, (_, i) => agent(`a${r}-${i}`)),
      ),
      slot: { x: r % 6, y: Math.floor(r / 6) },
    })),
  );
  const live = Object.fromEntries(
    plan.rooms.flatMap((r) =>
      r.workstations.flatMap((w) =>
        w.occupant ? [[w.occupant.id, { activity: "editing" as const }]] : [],
      ),
    ),
  );

  it("120 agents : au plus une pastille chacun, et aucun recouvrement entre Complets", () => {
    const bubbles = agentBubbles(plan, live);
    expect(new Set(bubbles.map((b) => b.agentId)).size).toBe(120);
    const view = { zoom: 90, azimuth: Math.PI / 4 };
    const resolved = resolveOverlaps(
      bubbles.map((bubble) => ({ bubble, mode: "full" as const })),
      view,
    );
    const full = resolved.filter((i) => i.mode === "full");
    expect(full.length).toBeGreaterThan(0);
    expect(resolveOverlaps(full, view).every((i) => i.mode === "full")).toBe(true);
  });
});

describe("bulle d'action : chemins (#8)", () => {
  const text = (detail: string, activity: "reading" | "editing" = "editing") =>
    activityBubble(activity, detail)?.text;

  it("garde le dossier parent et le fichier d'un chemin POSIX absolu, sans le début du chemin", () => {
    expect(text("Édite /home/louis/work/open-space/src/app.ts")).toBe("Édite …/src/app.ts");
    expect(text("Lit /opt/projets/serveur/config/prod.json", "reading")).toBe(
      "Lit …/config/prod.json",
    );
  });

  it("gère un chemin Windows (séparateur \\) et l'affiche avec /", () => {
    expect(text("Édite C:\\Users\\Jean\\work\\proj\\src\\app.ts")).toBe("Édite …/src/app.ts");
  });

  it("gère un chemin « ~ »", () => {
    expect(text("Lit ~/work/proj/src/app.ts", "reading")).toBe("Lit …/src/app.ts");
  });

  it("n'affiche jamais le nom d'utilisateur d'un chemin court sous le dossier personnel", () => {
    for (const detail of [
      "Édite /Users/jdupont/a.ts",
      "Édite /home/jdupont/a.ts",
      "Édite C:\\Users\\jdupont\\a.ts",
    ]) {
      const shown = text(detail)!;
      expect(shown, detail).not.toContain("jdupont");
      expect(shown, detail).toBe("Édite ~/a.ts");
    }
    expect(text("Édite /Users/jdupont/proj/a.ts")).toBe("Édite ~/proj/a.ts");
  });

  it("laisse intacts un chemin relatif court ou un nom de fichier", () => {
    expect(text("Édite src/app.ts")).toBe("Édite src/app.ts");
    expect(text("Lit README.md", "reading")).toBe("Lit README.md");
    expect(text("Lit /etc/hosts", "reading")).toBe("Lit /etc/hosts");
  });

  it("raccourcit un chemin relatif profond de la même façon", () => {
    expect(text("Édite src/features/office-scene/ui/room.tsx")).toBe("Édite …/ui/room.tsx");
  });

  it("n'affiche jamais le motif d'une recherche (Grep / Glob)", () => {
    expect(text("Cherche password=hunter2", "reading")).toBe("Cherche dans le code");
    expect(text("Cherche **/*.env", "reading")).toBe("Cherche dans le code");
    expect(text("Cherche", "reading")).toBe("Cherche dans le code");
  });

  it("dernier recours : un nom de fichier trop long est coupé au milieu", () => {
    const shown = text(`Édite ${"a".repeat(60)}.ts`)!;
    expect([...shown].length).toBeLessThanOrEqual(BUBBLE_MAX_CHARS);
    expect(shown).toContain("…");
  });
});

describe("unicode : normalisation et graphèmes (#8)", () => {
  it("compose les accents décomposés (NFD) avant de couper", () => {
    const decomposed = "e\u0301".repeat(50);
    const short = shortenMiddle(decomposed, 10);
    expect(short).toBe(short.normalize("NFC"));
    expect([...new Intl.Segmenter().segment(short)]).toHaveLength(10);
    expect(short.replaceAll("é", "").replace("…", "")).toBe("");
  });

  it("ne coupe jamais une séquence emoji (famille 👨‍👩‍👧)", () => {
    const family = "👨‍👩‍👧";
    const short = shortenMiddle(family.repeat(20), 10);
    expect([...new Intl.Segmenter().segment(short)]).toHaveLength(10);
    expect(short.replaceAll(family, "").replace("…", "")).toBe("");
  });

  it("le détail d'une bulle est lui aussi composé (NFC) et compté par graphème", () => {
    const text = activityBubble("editing", "Édite e\u0301.ts")!.text;
    expect(text).toBe("Édite é.ts");
  });
});

describe("pastille « Répond… » (#406)", () => {
  const show = (flags: Parameters<typeof pastilleContent>[0]["flags"], live?: "error") =>
    pastilleContent({
      offline: false,
      sharing: false,
      flags,
      ...(live ? { live: { activity: live } } : {}),
    }).text;

  it("un agent libre ou dont le travail est à relire affiche « Répond… »", () => {
    expect(show({ replying: true })).toBe("Répond…");
    expect(show({ replying: true, toReview: true })).toBe("Répond…");
  });

  it("ne masque jamais une erreur, une autorisation, une question ou un travail en cours", () => {
    expect(show({ replying: true }, "error")).toBe("Rencontre une erreur");
    expect(show({ replying: true, question: true })).toBe("Vous pose une question");
    expect(show({ replying: true, working: true })).toBe("Travaille");
    expect(
      pastilleContent({
        offline: false,
        sharing: false,
        flags: { replying: true },
        live: { activity: "waiting_permission" },
      }).state,
    ).toBe("permission");
  });
});
