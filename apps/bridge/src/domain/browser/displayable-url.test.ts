import { describe, expect, it } from "vitest";
import { DISPLAYABLE_URL_MAX_LENGTH, displayableUrl } from "./displayable-url";

describe("displayableUrl", () => {
  it("garde une URL ordinaire telle quelle", () => {
    expect(displayableUrl("https://example.com/a/b?q=1&page=2")).toBe(
      "https://example.com/a/b?q=1&page=2",
    );
  });

  it("retire les identifiants user:pass@", () => {
    const url = displayableUrl("https://alice:secret@example.com/x");
    expect(url).toBe("https://example.com/x");
    expect(url).not.toContain("secret");
    expect(url).not.toContain("alice");
  });

  it("retire le fragment", () => {
    expect(displayableUrl("https://example.com/p#access_token=abc")).toBe("https://example.com/p");
  });

  it("masque la valeur des paramètres nommés comme un secret", () => {
    const url = displayableUrl(
      "https://example.com/cb?q=chat&access_token=abc123&API_KEY=k&sig=zz&password=pw&page=2",
    );
    expect(url).toBe(
      "https://example.com/cb?q=chat&access_token=•••&API_KEY=•••&sig=•••&password=•••&page=2",
    );
    for (const secret of ["abc123", "pw", "zz"]) expect(url).not.toContain(secret);
  });

  it("masque aussi un paramètre secret sans valeur ni signe égal", () => {
    expect(displayableUrl("https://example.com/?token")).toBe("https://example.com/?token=•••");
  });

  it("conserve les paramètres non secrets encodés comme ils le sont", () => {
    expect(displayableUrl("https://example.com/?q=a%20b&x=%C3%A9")).toBe(
      "https://example.com/?q=a%20b&x=%C3%A9",
    );
  });

  it("coupe une URL trop longue avec une ellipse, sans dépasser la borne", () => {
    const url = displayableUrl(`https://example.com/${"a".repeat(5_000)}`);
    expect(url.length).toBeLessThanOrEqual(DISPLAYABLE_URL_MAX_LENGTH);
    expect(url.endsWith("…")).toBe(true);
    expect(url.startsWith("https://example.com/aaa")).toBe(true);
  });

  it("n'affiche que le schéma d'une URL qui n'est ni http(s) ni about:blank", () => {
    expect(displayableUrl("javascript:alert(document.cookie)")).toBe("javascript:…");
    expect(displayableUrl("data:text/html,<script>x</script>")).toBe("data:…");
    expect(displayableUrl("file:///etc/passwd")).toBe("file:…");
    expect(displayableUrl("about:blank")).toBe("about:blank");
  });

  it("renvoie un libellé neutre pour une adresse illisible", () => {
    expect(displayableUrl("pas une url")).toBe("(adresse illisible)");
    expect(displayableUrl("")).toBe("(adresse illisible)");
  });

  it("n'émet aucun caractère de contrôle ou de direction", () => {
    const url = displayableUrl("https://example.com/a‮b?x=\u0007");
    // eslint-disable-next-line no-control-regex -- vérification d'absence de contrôles
    expect(url).not.toMatch(/[\u0000-\u001f\u007f‮]/);
  });
});
