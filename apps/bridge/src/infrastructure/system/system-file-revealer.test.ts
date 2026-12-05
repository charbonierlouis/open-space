import { describe, expect, it } from "vitest";
import { SystemFileRevealer, type ExecFileFn } from "./system-file-revealer";

interface Call {
  file: string;
  args: readonly string[];
  options: object;
}

/** `execFile` simulé : enregistre l'appel et répond avec l'erreur donnée (ou rien). */
function fakeExec(error: (Error & { code?: unknown }) | null = null) {
  const calls: Call[] = [];
  const exec: ExecFileFn = (file, args, options, callback) => {
    calls.push({ file, args, options });
    callback(error);
  };
  return { calls, exec };
}

const FILE = "/home/u/projet/docs/mon plan.md";

describe("SystemFileRevealer", () => {
  it("macOS : open -R <fichier>, sans shell", async () => {
    const { calls, exec } = fakeExec();
    const result = await new SystemFileRevealer({ platform: "darwin", exec }).reveal(FILE);
    expect(result).toBe("revealed");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ file: "open", args: ["-R", FILE] });
    expect(calls[0]!.options).not.toHaveProperty("shell");
  });

  it("Windows : explorer.exe /select, <fichier>", async () => {
    const { calls, exec } = fakeExec();
    const file = "C:\\projet\\mon plan.md";
    await new SystemFileRevealer({ platform: "win32", exec }).reveal(file);
    expect(calls[0]).toMatchObject({ file: "explorer.exe", args: [`/select,"${file}"`] });
  });

  it("Windows : explorer renvoie 1 même en cas de succès, ce n'est pas un échec", async () => {
    const { exec } = fakeExec(Object.assign(new Error("exit 1"), { code: 1 }));
    expect(await new SystemFileRevealer({ platform: "win32", exec }).reveal("C:\\a.md")).toBe(
      "revealed",
    );
  });

  it("Windows : programme introuvable : indisponible", async () => {
    const { exec } = fakeExec(Object.assign(new Error("spawn"), { code: "ENOENT" }));
    expect(await new SystemFileRevealer({ platform: "win32", exec }).reveal("C:\\a.md")).toBe(
      "unavailable",
    );
  });

  it("Linux : xdg-open sur le DOSSIER du fichier (jamais sur le fichier, qui serait exécuté)", async () => {
    const { calls, exec } = fakeExec();
    await new SystemFileRevealer({ platform: "linux", exec }).reveal(FILE);
    expect(calls[0]).toMatchObject({ file: "xdg-open", args: ["/home/u/projet/docs"] });
  });

  it("Linux : échec (xdg-open absent, pas d'environnement graphique) : indisponible", async () => {
    const { exec } = fakeExec(
      Object.assign(new Error("spawn xdg-open ENOENT"), { code: "ENOENT" }),
    );
    expect(await new SystemFileRevealer({ platform: "linux", exec }).reveal(FILE)).toBe(
      "unavailable",
    );
    const failing = fakeExec(Object.assign(new Error("exit 3"), { code: 3 }));
    expect(
      await new SystemFileRevealer({ platform: "linux", exec: failing.exec }).reveal(FILE),
    ).toBe("unavailable");
  });

  it("macOS : un échec de open -R : indisponible", async () => {
    const { exec } = fakeExec(Object.assign(new Error("exit 1"), { code: 1 }));
    expect(await new SystemFileRevealer({ platform: "darwin", exec }).reveal(FILE)).toBe(
      "unavailable",
    );
  });

  it("une exception synchrone d'execFile : indisponible, sans rejet", async () => {
    const exec: ExecFileFn = () => {
      throw new Error("boom");
    };
    expect(await new SystemFileRevealer({ platform: "linux", exec }).reveal(FILE)).toBe(
      "unavailable",
    );
  });

  it("borne la durée du programme lancé et n'ouvre aucune fenêtre console", async () => {
    const { calls, exec } = fakeExec();
    await new SystemFileRevealer({ platform: "linux", exec }).reveal(FILE);
    expect(calls[0]!.options).toMatchObject({ timeout: expect.any(Number), windowsHide: true });
  });
});

describe("SystemFileRevealer — Windows, noms avec virgule (#124)", () => {
  it('un seul argument /select,"<fichier>" en arguments verbatim (virgule et espace)', async () => {
    const { calls, exec } = fakeExec();
    const file = "C:\\mon projet\\a,b.exe";
    await new SystemFileRevealer({ platform: "win32", exec }).reveal(file);
    expect(calls[0]).toMatchObject({
      file: "explorer.exe",
      args: [`/select,"${file}"`],
      options: { windowsVerbatimArguments: true },
    });
  });

  it("refuse un nom contenant un guillemet sans lancer de programme", async () => {
    const { calls, exec } = fakeExec();
    const result = await new SystemFileRevealer({ platform: "win32", exec }).reveal('C:\\a"b.md');
    expect(result).toBe("unavailable");
    expect(calls).toEqual([]);
  });
});
