import { describe, expect, it } from "vitest";
import { makeZip } from "@/testing/zip";
import { MAX_ZIP_ENTRIES, MAX_ZIP_UNCOMPRESSED_BYTES, inspectZip } from "./deliverable-zip";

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
});
