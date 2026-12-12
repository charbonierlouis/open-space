import { MAX_TOOL_NAME_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { suggestServerName } from "./server-name";

describe("suggestServerName", () => {
  it("préfère le titre au nom", () => {
    expect(suggestServerName({ name: "acme-mcp", title: "Acme" })).toBe("Acme");
  });

  it("retombe sur le nom sans titre, ou avec un titre vide ou blanc", () => {
    expect(suggestServerName({ name: "acme-mcp" })).toBe("acme-mcp");
    expect(suggestServerName({ name: "acme-mcp", title: "" })).toBe("acme-mcp");
    expect(suggestServerName({ name: "acme-mcp", title: "   " })).toBe("acme-mcp");
  });

  it("ignore un titre qui n'est pas une chaîne", () => {
    expect(suggestServerName({ name: "acme-mcp", title: 42 })).toBe("acme-mcp");
  });

  it("neutralise les caractères de contrôle et de direction par un marqueur visible", () => {
    expect(suggestServerName({ name: "a\u001b[31mb" })).toBe("a[U+001B][31mb");
    expect(suggestServerName({ name: "ab‮cd" })).toBe("ab[U+202E]cd");
  });

  it("fusionne les blancs et retire ceux des extrémités", () => {
    expect(suggestServerName({ name: "  Acme    Corp  " })).toBe("Acme Corp");
  });

  it("coupe à MAX_TOOL_NAME_LENGTH unités UTF-16 (comme le site), sans casser une paire de substitution", () => {
    const name = suggestServerName({ name: "😀".repeat(MAX_TOOL_NAME_LENGTH) });
    expect(name).toBe("😀".repeat(MAX_TOOL_NAME_LENGTH / 2));
    expect(name?.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    // Un emoji à cheval sur la limite est retiré en entier.
    const odd = suggestServerName({ name: `${"a".repeat(MAX_TOOL_NAME_LENGTH - 1)}😀` });
    expect(odd).toBe("a".repeat(MAX_TOOL_NAME_LENGTH - 1));
  });

  it("une chaîne brute de plus de 1 000 caractères : aucun nom", () => {
    expect(suggestServerName({ name: "a".repeat(1_001) })).toBeUndefined();
    expect(suggestServerName({ name: "a".repeat(1_000) })).toHaveLength(MAX_TOOL_NAME_LENGTH);
  });

  it("aucun nom exploitable : absent", () => {
    expect(suggestServerName({})).toBeUndefined();
    expect(suggestServerName({ name: "   " })).toBeUndefined();
    expect(suggestServerName({ name: 7 })).toBeUndefined();
  });
});
