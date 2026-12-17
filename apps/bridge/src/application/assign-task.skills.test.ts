import { SKILL_NEVER_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

const signal = () => new AbortController().signal;
const ask = (skill: string, tool = "Skill") => ({
  tool,
  input: { skill },
  toolUseId: "u1",
});

function started(opts: {
  skills?: string[];
  skillLevels?: Record<string, "never" | "ask" | "auto">;
  prompt?: string;
  agentSpec?: Record<string, unknown>;
}) {
  const h = createHarness();
  for (const name of opts.skills ?? []) h.skills.addSkill("/ws", name);
  h.core.assignTask.execute(
    assignCommand({
      ...(opts.prompt === undefined ? {} : { prompt: opts.prompt }),
      spec: {
        ...(opts.skillLevels ? { skillLevels: opts.skillLevels } : {}),
        ...opts.agentSpec,
      },
    }),
  );
  const launch = h.launcher.launches[0]!;
  let n = 0;
  const alwaysAllow = async (skill: string) => {
    void launch.callbacks.askPermission(ask(skill), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(n + 1));
    n += 1;
    expect(h.core.respondToPermission.execute(`req-${n}`, true, undefined, true)).toBe(true);
  };
  const requested = () => h.publisher.ofKind("PermissionRequested").length;
  return { h, launch, callbacks: launch.callbacks, alwaysAllow, requested };
}

describe("AssignTask : skills de l'espace de travail (#209)", () => {
  it("skill à la racine : fournie à la session d'une tâche dans un sous-dossier", () => {
    const { launch } = started({ skills: ["jira-ticket-analysis"] });
    expect(launch.request.cwd).toBe("/ws/projet");
    expect(launch.request.skills).toEqual([
      { name: "jira-ticket-analysis", directory: "/ws/.claude/skills/jira-ticket-analysis" },
    ]);
  });

  it("sans skill : liste vide, ni consigne ni changement de prompt", () => {
    const { launch } = started({ prompt: "Lance /jira-ticket-analysis sur TS-4331" });
    expect(launch.request.skills ?? []).toEqual([]);
    expect(launch.request.skillNotice).toBeUndefined();
    expect(launch.request.prompt).toBe("Lance /jira-ticket-analysis sur TS-4331");
  });

  it("skill réglée sur never : non fournie à la session, appel refusé avec le message dédié", async () => {
    const { launch, callbacks } = started({
      skills: ["deploy", "jira"],
      skillLevels: { deploy: "never" },
    });
    expect(launch.request.skills?.map((s) => s.name)).toEqual(["jira"]);
    expect(await callbacks.guard({ tool: "Skill", input: { skill: "deploy" } })).toEqual({
      decision: "deny",
      reason: SKILL_NEVER_MESSAGE,
    });
    expect(await callbacks.askPermission(ask("deploy"), signal())).toEqual({
      behavior: "deny",
      message: SKILL_NEVER_MESSAGE,
    });
  });

  it("niveaux : auto exécutée sans demande, ask et skill inconnue demandées", async () => {
    const { h, callbacks } = started({
      skills: ["a-skill", "b-skill"],
      skillLevels: { "a-skill": "auto", "b-skill": "ask" },
    });
    expect(await callbacks.guard({ tool: "Skill", input: { skill: "a-skill" } })).toEqual({
      decision: "none",
    });
    expect(await callbacks.askPermission(ask("a-skill"), signal())).toEqual({ behavior: "allow" });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    expect(await callbacks.guard({ tool: "Skill", input: { skill: "b-skill" } })).toEqual({
      decision: "ask",
    });
    expect(await callbacks.guard({ tool: "Skill", input: { skill: "inconnue" } })).toEqual({
      decision: "ask",
    });
  });

  it("l'appel de Skill est demandé puis exécuté", async () => {
    const { h, callbacks } = started({ skills: ["jira-ticket-analysis"] });
    expect(
      await callbacks.guard({ tool: "Skill", input: { skill: "jira-ticket-analysis" } }),
    ).toEqual({ decision: "ask" });
    const verdict = callbacks.askPermission(ask("jira-ticket-analysis"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", true);
    expect(await verdict).toEqual({ behavior: "allow" });
  });

  it("« Toujours autoriser » sur jira-ticket-analysis : appels suivants sans demande, autre skill demandée", async () => {
    const s = started({ skills: ["jira-ticket-analysis", "deploy"] });
    await s.alwaysAllow("jira-ticket-analysis");
    const before = s.requested();
    expect(
      await s.callbacks.guard({ tool: "Skill", input: { skill: "jira-ticket-analysis" } }),
    ).toEqual({ decision: "none" });
    expect(await s.callbacks.askPermission(ask("jira-ticket-analysis"), signal())).toEqual({
      behavior: "allow",
    });
    // Nom qualifié par le plugin : même skill.
    expect(
      await s.callbacks.askPermission(ask("open-space-workspace:jira-ticket-analysis"), signal()),
    ).toEqual({ behavior: "allow" });
    expect(s.requested()).toBe(before);
    expect(await s.callbacks.guard({ tool: "Skill", input: { skill: "deploy" } })).toEqual({
      decision: "ask",
    });
  });

  it("« Toujours autoriser » ne dure que pour la session : la tâche suivante repart des réglages", async () => {
    const s = started({ skills: ["jira-ticket-analysis"] });
    await s.alwaysAllow("jira-ticket-analysis");
    s.h.core.assignTask.execute(
      assignCommand({ taskId: "t2", attemptId: "at2", spec: { agentId: "a2" } }),
    );
    const second = s.h.launcher.launches[1]!.callbacks;
    expect(await second.guard({ tool: "Skill", input: { skill: "jira-ticket-analysis" } })).toEqual(
      {
        decision: "ask",
      },
    );
  });

  it("« Toujours autoriser » sur une skill inconnue ou never : simple accord", async () => {
    const s = started({ skills: ["deploy"], skillLevels: { deploy: "never" } });
    await s.alwaysAllow("inconnue");
    expect(await s.callbacks.guard({ tool: "Skill", input: { skill: "inconnue" } })).toEqual({
      decision: "ask",
    });
    expect(await s.callbacks.guard({ tool: "Skill", input: { skill: "deploy" } })).toMatchObject({
      decision: "deny",
    });
  });

  it("la skill relevée ne rend pas les outils qu'elle lance automatiques", async () => {
    const s = started({ skills: ["deploy"] });
    await s.alwaysAllow("deploy");
    expect(await s.callbacks.guard({ tool: "Bash", input: { command: "ls" } })).toEqual({
      decision: "ask",
    });
  });

  describe("déclenchement par `/<nom>`", () => {
    it("« Lance /jira-ticket-analysis sur TS-4331 » : consigne ajoutée, prompt utilisateur intact", () => {
      const { launch } = started({
        skills: ["jira-ticket-analysis"],
        prompt: "Lance /jira-ticket-analysis sur TS-4331",
      });
      expect(launch.request.skillNotice).toContain(
        'appelle l\'outil Skill avec skill "jira-ticket-analysis" avant de commencer',
      );
      expect(launch.request.prompt.startsWith("/")).toBe(false);
    });

    it("prompt qui commence par `/nom` : consigne ajoutée, prompt neutralisé", () => {
      const { launch } = started({
        skills: ["jira-ticket-analysis"],
        prompt: "/jira-ticket-analysis TS-4331",
      });
      expect(launch.request.skillNotice).toContain('skill "jira-ticket-analysis"');
      expect(launch.request.prompt.startsWith("/")).toBe(false);
      expect(launch.request.prompt).toContain("/jira-ticket-analysis TS-4331");
    });

    it("prompt qui commence par `/` sans skill correspondante : jamais envoyé tel quel au SDK", () => {
      const { launch } = started({ skills: ["deploy"], prompt: "/clear tout" });
      expect(launch.request.skillNotice).toBeUndefined();
      expect(launch.request.prompt.startsWith("/")).toBe(false);
    });

    it("mention d'une skill non découverte ou sur never : pas de consigne", () => {
      expect(
        started({ skills: ["deploy"], prompt: "lance /inconnue" }).launch.request.skillNotice,
      ).toBeUndefined();
      expect(
        started({ skills: ["deploy"], skillLevels: { deploy: "never" }, prompt: "lance /deploy" })
          .launch.request.skillNotice,
      ).toBeUndefined();
    });
  });

  describe("robustesse de la découverte", () => {
    it("découverte qui lève : la tâche échoue proprement (TaskFailed), sans exception ni agent bloqué", async () => {
      const h = createHarness();
      h.skills.addSkill("/ws", "a-skill");
      vi.spyOn(h.skills, "listFolders").mockImplementation(() => {
        throw new Error("disque illisible");
      });
      expect(() => h.core.assignTask.execute(assignCommand())).not.toThrow();
      await vi.waitFor(() => expect(h.publisher.ofKind("TaskFailed")).toHaveLength(1));
      expect(h.core.activeCount).toBe(0);
    });
  });
});
