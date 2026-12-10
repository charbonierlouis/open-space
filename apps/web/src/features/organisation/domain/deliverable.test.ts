import {
  MAX_DELIVERABLES_PER_TASK,
  MAX_DELIVERABLE_PATH_LENGTH,
  MAX_DELIVERABLE_TITLE_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  createDeliverable,
  deliverableKindOf,
  deliverableMimeOf,
  isInjectableScript,
  isSensitiveDeliverablePath,
  readModeFor,
  selectDeliverables,
} from "./deliverable";

const report = (override: Record<string, unknown> = {}) => ({
  path: "docs/plan.md",
  title: "Plan",
  bytes: 120,
  origin: "created",
  ...override,
});

const failure = (input: unknown) => {
  const result = createDeliverable(input);
  expect(result.ok).toBe(false);
  return result.ok ? null : result.error;
};

describe("deliverableKindOf : le type vient de l'extension, jamais du contenu", () => {
  it.each([
    ["maquette.html", "html"],
    ["docs/plan.MD", "markdown"],
    ["schema.mmd", "mermaid"],
    ["capture.png", "image"],
    ["logo.svg", "image"],
    ["data.csv", "csv"],
    ["film.srt", "subtitles"],
    ["rapport.pdf", "pdf"],
    ["config.json", "json"],
    ["src/app.ts", "code"],
    ["notes.txt", "text"],
    ["rapport.DOCX", "document"],
    ["budget.xlsx", "spreadsheet"],
    ["pitch.pptx", "presentation"],
    ["analyse.ipynb", "notebook"],
    ["voix.mp3", "audio"],
    ["son.wav", "audio"],
    ["demo.mp4", "video"],
    ["demo.webm", "video"],
    ["App.jsx", "code"],
    ["App.tsx", "code"],
  ])("%s -> %s", (path, kind) => {
    expect(deliverableKindOf(path)).toBe(kind);
  });

  it.each(["archive.zip", "Makefile", ".gitignore", "fichier.", "constructor", "a.constructor"])(
    "%s -> other (inconnu, sans extension ou nom du prototype)",
    (path) => {
      expect(deliverableKindOf(path)).toBe("other");
    },
  );
});

describe("isSensitiveDeliverablePath : secrets, clés et dépôt git exclus", () => {
  it.each([
    ".env",
    ".env.local",
    "apps/web/.ENV.production",
    "cle.pem",
    "certs/server.KEY",
    "store.p12",
    "id_rsa",
    "home/.ssh/config",
    ".git/config",
    "sous/.GIT/HEAD",
    ".aws/credentials",
    ".npmrc",
    "x/.netrc",
  ])("%s est sensible", (path) => {
    expect(isSensitiveDeliverablePath(path)).toBe(true);
  });

  it.each(["docs/plan.md", "environment.md", "keynote.pdf", "src/github.ts", "id_other.txt"])(
    "%s ne l'est pas",
    (path) => {
      expect(isSensitiveDeliverablePath(path)).toBe(false);
    },
  );
});

describe("createDeliverable", () => {
  it("construit un livrable : type recalculé depuis l'extension", () => {
    expect(createDeliverable(report())).toEqual({
      ok: true,
      value: {
        path: "docs/plan.md",
        kind: "markdown",
        title: "Plan",
        bytes: 120,
        origin: "created",
      },
    });
  });

  it("ignore un type annoncé par l'appelant : il refuse le champ en trop", () => {
    expect(failure(report({ kind: "html" }))).toMatchObject({ code: "invalid" });
  });

  it("refuse tout champ de contenu : seules les métadonnées sont acceptées", () => {
    for (const field of ["content", "data", "body", "base64"]) {
      expect(failure(report({ [field]: "secret" }))).toMatchObject({ code: "invalid", field });
    }
  });

  it.each([
    ["absolu", "/etc/passwd"],
    ["lecteur Windows", "C:/Users/x.txt"],
    ["remontée", "../secret.md"],
    ["remontée au milieu", "a/../../b.md"],
    ["point", "./a.md"],
    ["antislash", "a\\b.md"],
    ["segment vide", "a//b.md"],
    ["fin par séparateur", "a/b/"],
    ["octet nul", "a\0.md"],
    ["caractère de contrôle", "a\n.md"],
    ["vide", ""],
    ["trop long", `${"a".repeat(MAX_DELIVERABLE_PATH_LENGTH)}.md`],
    ["sensible", ".env"],
    ["sensible profond", "x/.git/config"],
  ])("refuse un chemin %s", (_name, path) => {
    expect(failure(report({ path }))).toMatchObject({ code: "invalid", field: "path" });
  });

  it("refuse un chemin qui n'est pas du texte", () => {
    expect(failure(report({ path: 3 }))).toMatchObject({ field: "path" });
    expect(failure({ title: "x", bytes: 1, origin: "created" })).toMatchObject({ field: "path" });
  });

  it("refuse une entrée qui n'est pas un objet", () => {
    for (const input of [null, "docs/plan.md", 3, ["a"]]) expect(failure(input)).not.toBeNull();
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "12", null])(
    "refuse la taille %s",
    (bytes) => {
      expect(failure(report({ bytes }))).toMatchObject({ field: "bytes" });
    },
  );

  it("accepte une taille nulle", () => {
    expect(createDeliverable(report({ bytes: 0 }))).toMatchObject({ ok: true });
  });

  it("refuse une origine inconnue", () => {
    expect(failure(report({ origin: "modified" }))).toMatchObject({ field: "origin" });
  });

  describe("titre", () => {
    const titleOf = (title: unknown) => {
      const result = createDeliverable(report({ title }));
      return result.ok ? result.value.title : null;
    };

    it("neutralise : contrôles, retours à la ligne et marques bidirectionnelles disparaissent", () => {
      expect(titleOf("  Plan\n\tde\u202E  campagne\u0007 ")).toBe("Plan de campagne");
    });

    it("est borné", () => {
      const title = titleOf("a".repeat(MAX_DELIVERABLE_TITLE_LENGTH + 50));
      expect(title).toHaveLength(MAX_DELIVERABLE_TITLE_LENGTH);
    });

    it("ne coupe pas une paire de substitution", () => {
      const title = titleOf(`${"a".repeat(MAX_DELIVERABLE_TITLE_LENGTH - 1)}😀`);
      expect(title).toBe("a".repeat(MAX_DELIVERABLE_TITLE_LENGTH - 1));
    });

    it("vide ou absent : le nom du fichier", () => {
      expect(titleOf("  \n ")).toBe("plan.md");
      const sansTitre = { path: "docs/plan.md", bytes: 1, origin: "created" };
      expect(createDeliverable(sansTitre)).toMatchObject({ ok: true, value: { title: "plan.md" } });
    });

    it("refuse un titre qui n'est pas du texte", () => {
      expect(failure(report({ title: 4 }))).toMatchObject({ field: "title" });
    });
  });
});

describe("selectDeliverables : la liste d'un bridge n'est pas fiable", () => {
  it("ignore les entrées invalides sans rejeter les autres", () => {
    const selected = selectDeliverables([
      report({ path: "a.md" }),
      report({ path: "../b.md" }),
      "n'importe quoi",
      report({ path: ".env" }),
      report({ path: "c.html" }),
    ]);
    expect(selected.map((d) => d.path)).toEqual(["a.md", "c.html"]);
  });

  it("dédoublonne par chemin : `declared` l'emporte, sinon la première", () => {
    const selected = selectDeliverables([
      report({ path: "a.md", title: "Créé", origin: "created" }),
      report({ path: "a.md", title: "Déclaré", origin: "declared" }),
      report({ path: "b.md", title: "Un" }),
      report({ path: "b.md", title: "Deux" }),
    ]);
    expect(selected).toEqual([
      expect.objectContaining({ path: "a.md", title: "Déclaré", origin: "declared" }),
      expect.objectContaining({ path: "b.md", title: "Un" }),
    ]);
  });

  it(`garde au plus ${MAX_DELIVERABLES_PER_TASK} livrables`, () => {
    const many = Array.from({ length: MAX_DELIVERABLES_PER_TASK + 15 }, (_, i) =>
      report({ path: `f${i}.md` }),
    );
    expect(selectDeliverables(many)).toHaveLength(MAX_DELIVERABLES_PER_TASK);
  });

  it("une valeur qui n'est pas une liste ne donne rien", () => {
    expect(selectDeliverables(undefined)).toEqual([]);
    expect(selectDeliverables("x")).toEqual([]);
  });
});

describe("deliverableMimeOf", () => {
  it("donne le type MIME de la table partagée, d'après l'extension seule", () => {
    expect(deliverableMimeOf("a/logo.SVG")).toBe("image/svg+xml");
    expect(deliverableMimeOf("rapport.pdf")).toBe("application/pdf");
    expect(deliverableMimeOf("maquette.html")).toBe("text/html");
    expect(deliverableMimeOf("notes.md")).toBe("text/markdown");
  });

  it.each([
    ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["a.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["a.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ["a.ipynb", "application/x-ipynb+json"],
    ["a.mp3", "audio/mpeg"],
    ["a.wav", "audio/wav"],
    ["a.mp4", "video/mp4"],
    ["a.webm", "video/webm"],
  ])("%s : %s (formats avancés, #153)", (path, mime) => {
    expect(deliverableMimeOf(path)).toBe(mime);
  });

  it("extension inconnue, absente ou héritée du prototype : octet-stream", () => {
    expect(deliverableMimeOf("archive.zip")).toBe("application/octet-stream");
    expect(deliverableMimeOf("Makefile")).toBe("application/octet-stream");
    expect(deliverableMimeOf("a.constructor")).toBe("application/octet-stream");
  });
});

describe("readModeFor : quand lire un composant compilé (#153)", () => {
  it.each(["a.jsx", "src/App.TSX"])("%s en protocole 15 : compiled", (path) => {
    expect(readModeFor(path, 15)).toBe("compiled");
    expect(readModeFor(path, 16)).toBe("compiled");
  });

  it.each([14, 12, null, undefined])(
    "protocole %s : raw (le bridge ignorerait mode)",
    (version) => {
      expect(readModeFor("a.jsx", version)).toBe("raw");
    },
  );

  it.each(["a.js", "a.ts", "a.md", "jsx", ".jsx", "a.jsx.txt"])("%s : raw", (path) => {
    expect(readModeFor(path, 15)).toBe("raw");
  });
});

describe("isInjectableScript : un bundle ne sort pas de sa balise <script>", () => {
  it("refuse </script (toute casse) et <!--", () => {
    expect(isInjectableScript("var a = '</script>';")).toBe(false);
    expect(isInjectableScript("x </ScRiPt ")).toBe(false);
    expect(isInjectableScript("a <!-- b")).toBe(false);
  });

  it("accepte un script ordinaire", () => {
    expect(isInjectableScript("(()=>{ if (a < b && c > d) run('<div>'); })();")).toBe(true);
    expect(isInjectableScript("")).toBe(true);
  });
});
