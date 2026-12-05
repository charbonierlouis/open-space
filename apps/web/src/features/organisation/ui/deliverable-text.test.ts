import { describe, expect, it } from "vitest";
import { decodeText, prettyJson } from "./deliverable-text";

describe("decodeText", () => {
  it("décode de l'UTF-8 et retire la marque BOM", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0xc3, 0xa9]))).toBe("é");
  });

  it("un octet invalide devient un caractère de remplacement, sans lever", () => {
    expect(decodeText(new Uint8Array([0x61, 0xff, 0x62]))).toBe("a�b");
  });
});

describe("prettyJson", () => {
  it("indente un JSON valide", () => {
    expect(prettyJson('{"a":[1,2],"b":{"c":null}}')).toEqual({
      valid: true,
      text: '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {\n    "c": null\n  }\n}',
    });
  });

  it("JSON invalide : texte d'origine, signalé", () => {
    expect(prettyJson("{pas du json")).toEqual({ valid: false, text: "{pas du json" });
  });
});
