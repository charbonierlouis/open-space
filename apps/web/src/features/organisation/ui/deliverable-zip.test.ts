import { describe, expect, it } from "vitest";
import { makeZip } from "./zip-fixtures";
import {
  MAX_ZIP_ENTRIES,
  MAX_ZIP_ENTRY_BYTES,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  inspectZip,
} from "./deliverable-zip";

describe("inspectZip : garde contre les archives piégées (#153)", () => {
  it("compte les entrées et la taille décompressée annoncée", () => {
    const zip = makeZip([
      { name: "a.xml", data: "abc" },
      { name: "b.xml", data: "de" },
    ]);
    expect(inspectZip(zip)).toEqual({ ok: true, value: { entries: 2, uncompressedBytes: 5 } });
  });

  it("pas une archive : not_zip", () => {
    expect(inspectZip(new TextEncoder().encode("bonjour, ce n'est pas un zip"))).toEqual({
      ok: false,
      error: "not_zip",
    });
    expect(inspectZip(new Uint8Array(0))).toEqual({ ok: false, error: "not_zip" });
  });

  it("archive tronquée : not_zip", () => {
    const zip = makeZip([{ name: "a.xml", data: "abc" }]);
    expect(inspectZip(zip.subarray(0, zip.length - 10))).toEqual({ ok: false, error: "not_zip" });
  });

  it("taille décompressée démesurée (bombe) : too_large", () => {
    const zip = makeZip([
      { name: "bombe.xml", data: "x", declaredSize: MAX_ZIP_UNCOMPRESSED_BYTES + 1 },
    ]);
    expect(inspectZip(zip)).toEqual({ ok: false, error: "too_large" });
  });

  it("plusieurs entrées dont la somme dépasse la limite : too_large", () => {
    const half = Math.floor(MAX_ZIP_UNCOMPRESSED_BYTES / 2) + 1;
    const zip = makeZip([
      { name: "a", data: "x", declaredSize: half },
      { name: "b", data: "x", declaredSize: half },
    ]);
    expect(inspectZip(zip)).toEqual({ ok: false, error: "too_large" });
  });

  it("trop d'entrées : too_many_entries", () => {
    const zip = makeZip(
      Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({ name: `f${i}`, data: "" })),
    );
    expect(inspectZip(zip)).toEqual({ ok: false, error: "too_many_entries" });
  });

  describe("annuaire qui ment : les octets réellement décompressés comptent (#153)", () => {
    const KIB = 1024;
    // Plafonds réduits (injectés) : le comportement est le même qu'aux valeurs de production, sans
    // décompresser des dizaines de Mio dans un test.
    const limits = { maxEntryBytes: 256 * KIB, maxTotalBytes: 400 * KIB };
    const spaces = (kib: number) => new Uint8Array(kib * KIB).fill(0x20);

    it("une entrée qui annonce 1 Kio mais en contient plus que le plafond par entrée : too_large", () => {
      const zip = makeZip([
        { name: "word/document.xml", data: spaces(300), compress: true, declaredSize: 1024 },
      ]);
      expect(zip.length).toBeLessThan(10 * KIB);
      expect(inspectZip(zip, limits)).toEqual({ ok: false, error: "too_large" });
    });

    it("plusieurs entrées honnêtes en apparence dont le total réel dépasse le plafond : too_large", () => {
      const part = spaces(200);
      const zip = makeZip(
        ["a", "b", "c"].map((name) => ({ name, data: part, compress: true, declaredSize: 10 })),
      );
      expect(inspectZip(zip, limits)).toEqual({ ok: false, error: "too_large" });
    });

    it("les plafonds par défaut sont ceux de la production", () => {
      expect(MAX_ZIP_ENTRY_BYTES).toBe(50 * 1024 * 1024);
      expect(MAX_ZIP_UNCOMPRESSED_BYTES).toBe(100 * 1024 * 1024);
    });

    it("une entrée compressée honnête est acceptée, avec sa vraie taille", () => {
      const zip = makeZip([{ name: "a.xml", data: "x".repeat(5000), compress: true }]);
      expect(inspectZip(zip)).toEqual({ ok: true, value: { entries: 1, uncompressedBytes: 5000 } });
    });

    it("un flux deflate abîmé : not_zip", () => {
      const zip = makeZip([{ name: "a.xml", data: "x".repeat(5000), compress: true }]);
      // Le contenu compressé commence après l'en-tête local (30 octets + nom).
      zip.fill(0xff, 30 + "a.xml".length, 30 + "a.xml".length + 8);
      expect(inspectZip(zip)).toEqual({ ok: false, error: "not_zip" });
    });
  });
});
