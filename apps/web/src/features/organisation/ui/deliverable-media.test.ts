import { describe, expect, it } from "vitest";
import { imageDataUrl, mediaPlayback, toBase64 } from "./deliverable-media";

const text = (value: string) => new TextEncoder().encode(value);

describe("toBase64", () => {
  it("encode des octets, y compris vides et volumineux", () => {
    expect(toBase64(new Uint8Array(0))).toBe("");
    expect(toBase64(text("Bonjour"))).toBe("Qm9uam91cg==");
    const big = new Uint8Array(1_000_000).fill(65);
    expect(atob(toBase64(big))).toBe("A".repeat(1_000_000));
  });
});

describe("imageDataUrl", () => {
  it("image raster : data URL avec le type MIME de la table", () => {
    expect(
      imageDataUrl({ kind: "image", mime: "image/png", data: new Uint8Array([1, 2, 3]) }),
    ).toBe("data:image/png;base64,AQID");
  });

  it("SVG : uniquement une data URL base64 (jamais le balisage lui-même, qui pourrait contenir un script)", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const url = imageDataUrl({ kind: "image", mime: "image/svg+xml", data: text(svg) });
    expect(url).toBe(`data:image/svg+xml;base64,${btoa(svg)}`);
    expect(url).not.toContain("<script");
    expect(url).not.toContain("<svg");
  });

  it.each(["image/gif", "image/webp", "image/jpeg"])("accepte %s", (mime) => {
    expect(imageDataUrl({ kind: "image", mime, data: new Uint8Array(1) })).toMatch(
      new RegExp(`^data:${mime};base64,`),
    );
  });

  it("refuse tout ce qui n'est pas une image de la table", () => {
    const data = new Uint8Array(1);
    expect(imageDataUrl({ kind: "html", mime: "text/html", data })).toBeNull();
    expect(imageDataUrl({ kind: "image", mime: "text/html", data })).toBeNull();
    expect(imageDataUrl({ kind: "image", mime: "image/png;text/html", data })).toBeNull();
    expect(imageDataUrl({ kind: "pdf", mime: "application/pdf", data })).toBeNull();
  });
});

describe("mediaPlayback : lecteur audio ou vidéo (#153)", () => {
  it.each([
    ["audio", "audio/mpeg", "audio"],
    ["audio", "audio/wav", "audio"],
    ["video", "video/mp4", "video"],
    ["video", "video/webm", "video"],
  ] as const)("%s %s : élément <%s>, type MIME de la table", (kind, mime, element) => {
    expect(mediaPlayback({ kind, mime })).toEqual({ element, mime });
  });

  it.each([
    ["audio", "video/mp4"],
    ["video", "audio/mpeg"],
    ["audio", "text/html"],
    ["video", "application/octet-stream"],
    ["image", "image/png"],
    ["other", "audio/mpeg"],
  ] as const)("%s avec %s : pas de lecteur (le contenu n'est jamais reniflé)", (kind, mime) => {
    expect(mediaPlayback({ kind, mime })).toBeNull();
  });

  it("un même type donne toujours le même objet : le lecteur n'est pas recréé à chaque rendu", () => {
    const first = mediaPlayback({ kind: "video", mime: "video/mp4" });
    const second = mediaPlayback({ kind: "video", mime: "video/mp4" });
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });
});
