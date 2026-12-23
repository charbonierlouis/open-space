import { describe, expect, it } from "vitest";
import {
  AGENT_FIRST_NAMES,
  agentNameKey,
  ensureNameAvailable,
  isAgentNameTaken,
  proposeAgentName,
  reservedAgentNames,
} from "./agent-name-proposal";
import { CEO_NAME } from "./ceo";
import { RECRUITMENT_CATALOGUE } from "./recruitment-catalogue";

describe("agentNameKey : règle « pris » (#444)", () => {
  it("ignore la casse, les accents et les espaces autour", () => {
    expect(agentNameKey("  Inès ")).toBe(agentNameKey("ines"));
    expect(agentNameKey("MAËL")).toBe(agentNameKey("mael"));
    // Forme composée ou décomposée : même nom.
    expect(agentNameKey("Chloé".normalize("NFD"))).toBe(agentNameKey("Chloé"));
  });

  it("garde les noms réellement différents", () => {
    expect(agentNameKey("Ines 2")).not.toBe(agentNameKey("Ines"));
    expect(isAgentNameTaken("Inez", ["Inès"])).toBe(false);
    expect(isAgentNameTaken(" INES ", ["Inès"])).toBe(true);
  });
});

describe("reservedAgentNames (#444)", () => {
  it("réunit les agents de l'entreprise, le catalogue intégré, les profils personnalisés et le CEO", () => {
    const reserved = reservedAgentNames(
      [{ name: "Ada" }, { name: "Grace" }],
      [{ draft: { name: "Zoé" } }],
    );
    for (const name of ["Ada", "Grace", "Zoé", CEO_NAME, "Camille"]) {
      expect(isAgentNameTaken(name, reserved), name).toBe(true);
    }
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(reserved).toContain(profile.draft.name);
    }
  });
});

describe("ensureNameAvailable (#444)", () => {
  it("accepte un nom libre et refuse un nom pris (agent_name_taken)", () => {
    expect(ensureNameAvailable("Ada", ["Grace"])).toMatchObject({ ok: true });
    expect(ensureNameAvailable("ada", ["Ada"])).toEqual({
      ok: false,
      error: { code: "agent_name_taken", message: "Ce nom est déjà pris." },
    });
  });
});

describe("AGENT_FIRST_NAMES (#444)", () => {
  it("contient au moins 50 prénoms sans doublon selon la règle « pris »", () => {
    expect(AGENT_FIRST_NAMES.length).toBeGreaterThanOrEqual(50);
    expect(new Set(AGENT_FIRST_NAMES.map(agentNameKey)).size).toBe(AGENT_FIRST_NAMES.length);
  });

  it("est disjointe des noms du catalogue intégré et du CEO", () => {
    const builtIn = reservedAgentNames([], []);
    expect(AGENT_FIRST_NAMES.filter((name) => isAgentNameTaken(name, builtIn))).toEqual([]);
  });

  it("ne contient que des noms valides (1 à 80 caractères, sans espaces autour)", () => {
    for (const name of AGENT_FIRST_NAMES) {
      expect(name).toBe(name.trim());
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(80);
    }
  });
});

describe("proposeAgentName (#444)", () => {
  it("propose un prénom libre choisi par l'aléa injecté", () => {
    const [first, second] = AGENT_FIRST_NAMES;
    expect(proposeAgentName([], () => 0)).toBe(first);
    expect(proposeAgentName([first!.toUpperCase()], () => 0)).toBe(second);
    expect(proposeAgentName([], () => 0.999999)).toBe(AGENT_FIRST_NAMES.at(-1));
  });

  it("reste dans la liste si l'aléa vaut 1", () => {
    expect(proposeAgentName([], () => 1)).toBe(AGENT_FIRST_NAMES.at(-1));
  });

  it("renvoie null quand tous les prénoms sont pris", () => {
    expect(proposeAgentName(AGENT_FIRST_NAMES, () => 0)).toBeNull();
  });
});
