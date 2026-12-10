import {
  MAX_COMPILE_ERROR_LENGTH,
  MAX_IMPORT_SPECIFIER_LENGTH,
  REACT_COMPONENT_MODULES,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  containsForbiddenScriptSequence,
  formatCompileMessage,
  isComponentModule,
  reactComponentLanguage,
  sanitizeCompileMessage,
  sanitizeImportSpecifier,
} from "./component-compilation";

describe("reactComponentLanguage", () => {
  it.each([
    ["Carte.jsx", "jsx"],
    ["src/Carte.tsx", "tsx"],
    ["CARTE.TSX", "tsx"],
    ["a.b.jsx", "jsx"],
  ])("%s : %s", (path, language) => {
    expect(reactComponentLanguage(path)).toBe(language);
  });

  it.each(["Carte.js", "Carte.ts", "Carte", "jsx", "dossier.tsx/readme.md", "Carte.tsx.txt"])(
    "%s : aucune compilation",
    (path) => {
      expect(reactComponentLanguage(path)).toBeNull();
    },
  );
});

describe("isComponentModule", () => {
  it.each(REACT_COMPONENT_MODULES)("%s est admis", (name) => {
    expect(isComponentModule(name)).toBe(true);
  });

  it.each([
    "axios",
    "./Button",
    "../x",
    "/etc/passwd",
    "node:fs",
    "fs",
    "https://cdn.example/x.js",
    "react/",
    "React",
    "react-dom/server",
    "recharts/lib/x",
    "lucide-react/dist/x",
    "",
  ])("%s est refusé", (name) => {
    expect(isComponentModule(name)).toBe(false);
  });
});

describe("sanitizeImportSpecifier", () => {
  it("garde le spécificateur tel qu'écrit", () => {
    expect(sanitizeImportSpecifier("./Button")).toBe("./Button");
    expect(sanitizeImportSpecifier("@scope/pkg")).toBe("@scope/pkg");
  });

  it("neutralise les caractères de contrôle", () => {
    const out = sanitizeImportSpecifier("a\u0000b\nc\u001bd\u007fe\u0085f");
    expect(out).toBe("a\uFFFDb\uFFFDc\uFFFDd\uFFFDe\uFFFDf");
  });

  it("coupe à MAX_IMPORT_SPECIFIER_LENGTH", () => {
    expect(sanitizeImportSpecifier("a".repeat(MAX_IMPORT_SPECIFIER_LENGTH + 50))).toHaveLength(
      MAX_IMPORT_SPECIFIER_LENGTH,
    );
    expect(sanitizeImportSpecifier("a".repeat(MAX_IMPORT_SPECIFIER_LENGTH))).toHaveLength(
      MAX_IMPORT_SPECIFIER_LENGTH,
    );
  });

  it("ne coupe pas au milieu d'une paire de substitution", () => {
    const out = sanitizeImportSpecifier("a".repeat(MAX_IMPORT_SPECIFIER_LENGTH - 1) + "😀");
    expect(out).toBe("a".repeat(MAX_IMPORT_SPECIFIER_LENGTH - 1));
  });
});

describe("formatCompileMessage", () => {
  it("ligne L, colonne C : texte (colonne affichée à partir de 1)", () => {
    expect(formatCompileMessage({ line: 12, column: 4, text: 'Expected "}"' })).toBe(
      'ligne 12, colonne 5 : Expected "}"',
    );
  });

  it("sans position : le texte seul", () => {
    expect(formatCompileMessage({ text: "Aucun export par défaut" })).toBe(
      "Aucun export par défaut",
    );
  });
});

describe("sanitizeCompileMessage", () => {
  it("remplace les caractères de contrôle par des espaces", () => {
    expect(sanitizeCompileMessage("a\nb\u0000c")).toBe("a b c");
  });

  it("coupe à MAX_COMPILE_ERROR_LENGTH", () => {
    expect(sanitizeCompileMessage("x".repeat(MAX_COMPILE_ERROR_LENGTH + 9))).toHaveLength(
      MAX_COMPILE_ERROR_LENGTH,
    );
  });

  it("n'expose aucun chemin absolu", () => {
    expect(sanitizeCompileMessage("Could not read /home/louis/projet/a.tsx : boom")).not.toContain(
      "/home/louis",
    );
    expect(sanitizeCompileMessage("échec C:\\Users\\louis\\a.tsx")).not.toContain("louis");
  });
});

describe("containsForbiddenScriptSequence", () => {
  it.each(["</script", "</SCRIPT>", "</ScRiPt >", "<!--", "x<!--y", "a</Script\n"])(
    "%j est détecté",
    (text) => {
      expect(containsForbiddenScriptSequence(`var a="${text}"`)).toBe(true);
    },
  );

  it.each(["<script>", "<\\/script", "<\\!--", "a < b", "</scrip", "<!-"])(
    "%j est inoffensif",
    (text) => {
      expect(containsForbiddenScriptSequence(`var a="${text}"`)).toBe(false);
    },
  );
});
