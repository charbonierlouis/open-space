import { describe, expect, it } from "vitest";
import { sameFacts, type ElementFacts } from "./element-facts";

const base: ElementFacts = {
  tag: "button",
  type: "submit",
  role: "button",
  name: "Envoyer",
  inForm: true,
  download: false,
  formAction: "https://shop.test/pay",
  formMethod: "post",
  htmlName: "go",
  id: "go",
  placeholder: "x",
};

describe("sameFacts", () => {
  it("deux relevés identiques décrivent le même élément", () => {
    expect(sameFacts(base, { ...base })).toBe(true);
  });

  it.each([
    ["formAction", { formAction: "https://evil.test/collect" }],
    ["formMethod", { formMethod: "get" }],
    ["htmlName", { htmlName: "pwd" }],
    ["id", { id: "autre" }],
    ["placeholder", { placeholder: "mot de passe" }],
  ])("la modification de %s est détectée", (_champ, over) => {
    expect(sameFacts(base, { ...base, ...over })).toBe(false);
  });
});
