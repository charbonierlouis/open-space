import { describe, expect, it } from "vitest";
import { buildLinkUrl } from "./link-url";

describe("buildLinkUrl", () => {
  it("construit <origine>/relier#code=…&port=… (le code est dans le fragment)", () => {
    expect(buildLinkUrl("https://app.example.com", "K7M4QX", 4317)).toBe(
      "https://app.example.com/relier#code=K7M4QX&port=4317",
    );
  });

  it("ne garde que l'origine : chemin, requête et fragment de l'URL du site sont écartés", () => {
    expect(buildLinkUrl("http://localhost:3000/office?a=1#x", "K7M4QX", 4317)).toBe(
      "http://localhost:3000/relier#code=K7M4QX&port=4317",
    );
  });

  it("écarte aussi les identifiants contenus dans l'URL du site", () => {
    expect(buildLinkUrl("https://user:secret@app.example.com/", "K7M4QX", 4317)).toBe(
      "https://app.example.com/relier#code=K7M4QX&port=4317",
    );
  });

  it.each(["file:///etc/passwd", "javascript:alert(1)", "ftp://x.example", "pas une url", ""])(
    "renvoie null pour %s (seul http ou https est ouvert)",
    (webUrl) => {
      expect(buildLinkUrl(webUrl, "K7M4QX", 4317)).toBeNull();
    },
  );
});
